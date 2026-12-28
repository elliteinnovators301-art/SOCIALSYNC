import type { EnvConfig } from "../config/env";

/**
 * Strictly scoped purposes permitted in the development-only email outbox.
 * NGO invitation tokens are intentionally excluded.
 */
export const DEV_OUTBOX_PURPOSES = [
  "email_verification",
  "password_reset",
] as const;

export type DevOutboxPurpose = (typeof DEV_OUTBOX_PURPOSES)[number];

export interface DevEmailOutboxEntry {
  purpose: DevOutboxPurpose;
  to: string;
  token: string;
  actionUrl: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface DevEmailOutboxOptions {
  clientUrl: string;
  maxEntries?: number;
  now?: () => Date;
}

const DEFAULT_MAX_ENTRIES = 100;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function makeKey(email: string, purpose: DevOutboxPurpose): string {
  return `${purpose}:${normalizeEmail(email)}`;
}

function buildActionUrl(
  clientUrl: string,
  purpose: DevOutboxPurpose,
  rawToken: string
): string {
  const base = clientUrl.replace(/\/+$/, "");
  const route =
    purpose === "email_verification" ? "/verify-email" : "/reset-password";
  return `${base}${route}?token=${encodeURIComponent(rawToken)}`;
}

/**
 * Strict activation gate: active ONLY in local development with explicit
 * opt-in flag AND disabled outbound email provider. Never active in production
 * or default test environments.
 */
export function isDevEmailOutboxActive(
  env: Partial<
    Pick<EnvConfig, "NODE_ENV" | "ENABLE_DEV_EMAIL_OUTBOX" | "EMAIL_PROVIDER">
  >
): boolean {
  return (
    env.NODE_ENV === "development" &&
    env.ENABLE_DEV_EMAIL_OUTBOX === true &&
    env.EMAIL_PROVIDER === "disabled"
  );
}

/**
 * Bounded, strictly in-memory development email outbox.
 *
 * Security invariants:
 * - Never writes tokens to MongoDB, filesystem, or logs.
 * - Scoped strictly by normalized (email, purpose).
 * - Automatically prunes expired entries on every write/read.
 * - Overwrites older entries when a new token is issued for the same
 *   (email, purpose) and clears on successful token consumption.
 */
export function createDevEmailOutbox(options: DevEmailOutboxOptions) {
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const nowFn = options.now ?? (() => new Date());
  const entries = new Map<string, DevEmailOutboxEntry>();

  function pruneExpired(now: Date): void {
    for (const [key, entry] of entries.entries()) {
      if (entry.expiresAt <= now) {
        entries.delete(key);
      }
    }
  }

  return {
    record(input: {
      purpose: DevOutboxPurpose;
      to: string;
      rawToken: string;
      expiresAt: Date;
    }): void {
      const now = nowFn();
      pruneExpired(now);

      if (input.expiresAt <= now) {
        return;
      }

      const normalizedEmail = normalizeEmail(input.to);
      const key = makeKey(normalizedEmail, input.purpose);

      // Re-insert so Map iteration order tracks insertion recency.
      entries.delete(key);
      while (entries.size >= maxEntries) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === undefined) break;
        entries.delete(oldestKey);
      }

      entries.set(key, {
        purpose: input.purpose,
        to: normalizedEmail,
        token: input.rawToken,
        actionUrl: buildActionUrl(
          options.clientUrl,
          input.purpose,
          input.rawToken
        ),
        expiresAt: new Date(input.expiresAt.getTime()),
        createdAt: new Date(now.getTime()),
      });
    },

    getLatest(
      email: string,
      purpose: DevOutboxPurpose
    ): DevEmailOutboxEntry | null {
      const now = nowFn();
      pruneExpired(now);

      const entry = entries.get(makeKey(email, purpose));
      if (!entry || entry.expiresAt <= now) {
        return null;
      }
      return {
        purpose: entry.purpose,
        to: entry.to,
        token: entry.token,
        actionUrl: entry.actionUrl,
        expiresAt: new Date(entry.expiresAt.getTime()),
        createdAt: new Date(entry.createdAt.getTime()),
      };
    },

    clear(email: string, purpose: DevOutboxPurpose): boolean {
      return entries.delete(makeKey(email, purpose));
    },

    clearAll(): void {
      entries.clear();
    },

    size(): number {
      pruneExpired(nowFn());
      return entries.size;
    },
  };
}

export type DevEmailOutbox = ReturnType<typeof createDevEmailOutbox>;

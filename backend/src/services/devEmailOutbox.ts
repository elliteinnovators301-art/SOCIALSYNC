import type { EnvConfig } from "../config/env";

/**
 * Strictly scoped purposes permitted in the development-only email outbox.
 * Active ONLY when NODE_ENV=development, ENABLE_DEV_EMAIL_OUTBOX=true, and
 * EMAIL_PROVIDER=disabled. Never active in production or default test modes.
 */
export const DEV_OUTBOX_PURPOSES = [
  "email_verification",
  "password_reset",
  "ngo_invitation",
] as const;

export type DevOutboxPurpose = (typeof DEV_OUTBOX_PURPOSES)[number];

export interface DevEmailOutboxEntry {
  purpose: DevOutboxPurpose;
  to: string;
  token: string;
  actionUrl: string;
  expiresAt: Date;
  createdAt: Date;
  ngoName?: string;
  role?: string;
  invitationId?: string;
  tokenVersion?: number;
}

export interface DevOutboxClearMatch {
  invitationId?: string;
  tokenVersion?: number;
  /** When true (default for invitation clears without tokenVersion filter), prevents late in-flight writes from reintroducing this invitation. */
  tombstone?: boolean;
}

export interface DevEmailOutboxOptions {
  clientUrl: string;
  maxEntries?: number;
  maxTombstones?: number;
  tombstoneTtlMs?: number;
  now?: () => Date;
}

const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_MAX_TOMBSTONES = 500;
const DEFAULT_TOMBSTONE_TTL_MS = 72 * 3_600_000; // Matches 72h invitation TTL

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function makeKey(
  email: string,
  purpose: DevOutboxPurpose,
  invitationId?: string
): string {
  if (purpose === "ngo_invitation" && invitationId) {
    return `${purpose}:id:${invitationId}`;
  }
  return `${purpose}:${normalizeEmail(email)}`;
}

function cloneEntry(entry: DevEmailOutboxEntry): DevEmailOutboxEntry {
  return {
    purpose: entry.purpose,
    to: entry.to,
    token: entry.token,
    actionUrl: entry.actionUrl,
    expiresAt: new Date(entry.expiresAt.getTime()),
    createdAt: new Date(entry.createdAt.getTime()),
    ...(entry.ngoName ? { ngoName: entry.ngoName } : {}),
    ...(entry.role ? { role: entry.role } : {}),
    ...(entry.invitationId ? { invitationId: entry.invitationId } : {}),
    ...(entry.tokenVersion !== undefined
      ? { tokenVersion: entry.tokenVersion }
      : {}),
  };
}

function buildActionUrl(
  clientUrl: string,
  purpose: DevOutboxPurpose,
  rawToken: string
): string {
  const base = clientUrl.trim().replace(/\/+$/, "");
  const route =
    purpose === "email_verification"
      ? "/verify-email"
      : purpose === "password_reset"
        ? "/reset-password"
        : "/invitations/accept";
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
  const maxTombstones = options.maxTombstones ?? DEFAULT_MAX_TOMBSTONES;
  const tombstoneTtlMs = options.tombstoneTtlMs ?? DEFAULT_TOMBSTONE_TTL_MS;
  const nowFn = options.now ?? (() => new Date());
  const entries = new Map<string, DevEmailOutboxEntry>();
  const closedInvitations = new Map<string, number>();

  function pruneExpired(now: Date): void {
    for (const [key, entry] of entries.entries()) {
      if (entry.expiresAt <= now) {
        entries.delete(key);
      }
    }
    const cutoff = now.getTime() - tombstoneTtlMs;
    for (const [invId, closedAt] of closedInvitations.entries()) {
      if (closedAt <= cutoff) {
        closedInvitations.delete(invId);
      }
    }
  }

  function addTombstone(invitationId: string, now: Date): void {
    closedInvitations.delete(invitationId);
    while (closedInvitations.size >= maxTombstones) {
      const oldest = closedInvitations.keys().next().value;
      if (oldest === undefined) break;
      closedInvitations.delete(oldest);
    }
    closedInvitations.set(invitationId, now.getTime());
  }

  return {
    /**
     * Records a development email token in memory.
     * Returns false (and refuses to overwrite) when the entry is expired,
     * when the invitation was already tombstoned (accepted/revoked), or when
     * a newer tokenVersion is already recorded for that invitationId.
     */
    record(input: {
      purpose: DevOutboxPurpose;
      to: string;
      rawToken: string;
      expiresAt: Date;
      ngoName?: string;
      role?: string;
      invitationId?: string;
      tokenVersion?: number;
    }): boolean {
      const now = nowFn();
      pruneExpired(now);

      if (input.expiresAt <= now) {
        return false;
      }

      if (input.purpose === "ngo_invitation" && input.invitationId) {
        if (closedInvitations.has(input.invitationId)) {
          return false;
        }
        const existingById = entries.get(
          makeKey(input.to, input.purpose, input.invitationId)
        );
        if (
          existingById &&
          existingById.tokenVersion !== undefined &&
          input.tokenVersion !== undefined &&
          input.tokenVersion < existingById.tokenVersion
        ) {
          return false;
        }
      }

      const normalizedEmail = normalizeEmail(input.to);
      const key = makeKey(normalizedEmail, input.purpose, input.invitationId);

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
        ...(input.ngoName ? { ngoName: input.ngoName } : {}),
        ...(input.role ? { role: input.role } : {}),
        ...(input.invitationId ? { invitationId: input.invitationId } : {}),
        ...(input.tokenVersion !== undefined
          ? { tokenVersion: input.tokenVersion }
          : {}),
      });
      return true;
    },

    getByInvitationId(
      invitationId: string,
      email?: string
    ): DevEmailOutboxEntry | null {
      const now = nowFn();
      pruneExpired(now);

      const entry = entries.get(makeKey(email ?? "", "ngo_invitation", invitationId));
      if (!entry || entry.expiresAt <= now) {
        return null;
      }
      if (email && entry.to !== normalizeEmail(email)) {
        return null;
      }
      return cloneEntry(entry);
    },

    listForRecipient(
      email: string,
      purpose?: DevOutboxPurpose
    ): DevEmailOutboxEntry[] {
      const now = nowFn();
      pruneExpired(now);

      const normalizedEmail = normalizeEmail(email);
      const matched: DevEmailOutboxEntry[] = [];
      for (const entry of entries.values()) {
        if (entry.to !== normalizedEmail) continue;
        if (purpose && entry.purpose !== purpose) continue;
        if (entry.expiresAt <= now) continue;
        matched.push(cloneEntry(entry));
      }
      // Return most recently recorded entries first (Map preserves insertion order).
      return matched.reverse();
    },

    getLatest(
      email: string,
      purpose: DevOutboxPurpose
    ): DevEmailOutboxEntry | null {
      const now = nowFn();
      pruneExpired(now);

      const normalizedEmail = normalizeEmail(email);
      let latest: DevEmailOutboxEntry | null = null;
      for (const entry of entries.values()) {
        if (
          entry.purpose === purpose &&
          entry.to === normalizedEmail &&
          entry.expiresAt > now
        ) {
          latest = entry;
        }
      }
      return latest ? cloneEntry(latest) : null;
    },

    clear(
      email: string,
      purpose: DevOutboxPurpose,
      match?: DevOutboxClearMatch
    ): boolean {
      const now = nowFn();
      pruneExpired(now);
      const normalizedEmail = normalizeEmail(email);

      if (purpose === "ngo_invitation" && match?.invitationId) {
        const key = makeKey(normalizedEmail, purpose, match.invitationId);
        const existing = entries.get(key);
        if (existing && existing.to !== normalizedEmail) {
          return false;
        }
        if (
          match.tokenVersion !== undefined &&
          (!existing || existing.tokenVersion !== match.tokenVersion)
        ) {
          return false;
        }
        if (match.tombstone === true || (match.tombstone !== false && match.tokenVersion === undefined)) {
          addTombstone(match.invitationId, now);
        }
        return entries.delete(key);
      }

      const key = makeKey(normalizedEmail, purpose);
      if (match) {
        const existing = entries.get(key);
        if (!existing) return false;
        if (
          match.invitationId !== undefined &&
          existing.invitationId !== match.invitationId
        ) {
          return false;
        }
        if (
          match.tokenVersion !== undefined &&
          existing.tokenVersion !== match.tokenVersion
        ) {
          return false;
        }
      }
      return entries.delete(key);
    },

    clearAll(): void {
      entries.clear();
      closedInvitations.clear();
    },

    size(): number {
      pruneExpired(nowFn());
      return entries.size;
    },
  };
}

export type DevEmailOutbox = ReturnType<typeof createDevEmailOutbox>;

import { z } from "zod";
import {
  hasSavedSmtpCredentials,
  loadSmtpCredentials,
} from "../services/smtpCredentialStore";

const LOG_LEVELS = [
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
] as const;

const SAME_SITE_VALUES = ["lax", "strict", "none"] as const;
export type CookieSameSite = (typeof SAME_SITE_VALUES)[number];

const DURATION_REGEX = /^(\d+)([smhd])$/;

function isValidOrigin(value: string): boolean {
  if (!value || value === "*") return false;
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.origin === value
    );
  } catch {
    return false;
  }
}

export function parseDurationToMs(duration: string): number {
  const match = DURATION_REGEX.exec(duration.trim());
  if (!match) {
    throw new Error(
      `Invalid duration "${duration}". Use positive integer followed by s, m, h, or d (e.g., 15m, 7d).`
    );
  }
  const amount = Number(match[1]);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`Invalid duration amount in "${duration}"`);
  }
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
  };
  return amount * multipliers[unit];
}

function parseBooleanFlag(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string" || value.trim() === "") return fallback;
  const lower = value.trim().toLowerCase();
  if (lower === "true" || lower === "1") return true;
  if (lower === "false" || lower === "0") return false;
  throw new Error(`Invalid boolean flag value "${value}"`);
}

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().positive().max(65535).default(5000),
  MONGODB_URI: z
    .string()
    .trim()
    .min(1, "MONGODB_URI is required")
    .refine(
      (val) => val.startsWith("mongodb://") || val.startsWith("mongodb+srv://"),
      "MONGODB_URI must start with mongodb:// or mongodb+srv://"
    ),
  CLIENT_URL: z
    .string()
    .trim()
    .refine(
      isValidOrigin,
      "CLIENT_URL must be a valid http(s) origin without trailing slash or wildcard"
    )
    .default("http://localhost:3000"),
  CORS_ALLOWED_ORIGINS: z.string().trim().optional(),
  LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(200),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60_000),
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(20),
  SHUTDOWN_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(60_000)
    .default(10_000),

  // Auth & JWT configuration (supports existing JWT_SECRET / JWT_EXPIRES_IN without hardcoded secrets)
  JWT_ACCESS_SECRET: z.string().trim().optional(),
  JWT_SECRET: z.string().trim().optional(),
  JWT_ACCESS_EXPIRES_IN: z.string().trim().optional(),
  JWT_EXPIRES_IN: z.string().trim().optional(),
  JWT_ISSUER: z.string().trim().min(1).default("socialsync-api"),
  JWT_AUDIENCE: z.string().trim().min(1).default("socialsync-web"),
  REFRESH_TOKEN_EXPIRES_IN: z.string().trim().default("7d"),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),

  // Refresh & CSRF Cookie settings
  CSRF_SECRET: z.string().trim().optional(),
  COOKIE_NAME: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,64}$/)
    .default("socialsync_refresh"),
  CSRF_COOKIE_NAME: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,64}$/)
    .default("socialsync_csrf"),
  COOKIE_SECURE: z.string().trim().optional(),
  COOKIE_SAME_SITE: z.enum(SAME_SITE_VALUES).default("lax"),
  COOKIE_DOMAIN: z.string().trim().optional(),

  // Email Verification, Password Reset & SMTP Configuration
  REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: z.string().trim().optional(),
  PASSWORD_RESET_EXPIRES_IN: z.string().trim().default("20m"),
  EMAIL_VERIFICATION_EXPIRES_IN: z.string().trim().default("24h"),
  EMAIL_PROVIDER: z.enum(["disabled", "smtp"]).default("disabled"),
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().positive().max(65535).optional(),
  SMTP_SECURE: z.string().trim().optional(),
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().trim().optional(),
  EMAIL_FROM: z.string().trim().optional(),
  SMTP_CONNECTION_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(60_000)
    .default(10_000),
  SMTP_SOCKET_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(60_000)
    .default(15_000),
  // Opt-in local development-only in-memory email outbox (rejected in production).
  ENABLE_DEV_EMAIL_OUTBOX: z.string().trim().optional(),
});

export interface EnvConfig {
  NODE_ENV: "development" | "test" | "production";
  PORT: number;
  MONGODB_URI: string;
  CLIENT_URL: string;
  corsAllowedOrigins: string[];
  LOG_LEVEL: (typeof LOG_LEVELS)[number];
  RATE_LIMIT_WINDOW_MS: number;
  RATE_LIMIT_MAX_REQUESTS: number;
  AUTH_RATE_LIMIT_WINDOW_MS: number;
  AUTH_RATE_LIMIT_MAX_REQUESTS: number;
  SHUTDOWN_TIMEOUT_MS: number;

  JWT_ACCESS_SECRET: string;
  CSRF_SECRET?: string;
  JWT_ACCESS_EXPIRES_IN: string;
  JWT_ISSUER: string;
  JWT_AUDIENCE: string;
  REFRESH_TOKEN_EXPIRES_IN: string;
  refreshTokenTtlMs: number;
  BCRYPT_ROUNDS: number;

  COOKIE_NAME: string;
  CSRF_COOKIE_NAME: string;
  COOKIE_SECURE: boolean;
  COOKIE_SAME_SITE: CookieSameSite;
  COOKIE_DOMAIN?: string;

  REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: boolean;
  passwordResetTtlMs: number;
  emailVerificationTtlMs: number;
  EMAIL_PROVIDER: "disabled" | "smtp";
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SMTP_SECURE?: boolean;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  EMAIL_FROM?: string;
  SMTP_CONNECTION_TIMEOUT_MS: number;
  SMTP_SOCKET_TIMEOUT_MS: number;
  ENABLE_DEV_EMAIL_OUTBOX: boolean;
}

let cachedEnv: EnvConfig | null = null;

function parseAllowedOrigins(
  clientUrl: string,
  extraCsv?: string
): string[] {
  const candidates = extraCsv
    ? extraCsv
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [clientUrl];

  for (const origin of candidates) {
    if (!isValidOrigin(origin)) {
      throw new Error(
        `Invalid CORS origin "${origin}": must be an exact http(s) origin without trailing slash or wildcard`
      );
    }
  }

  return Array.from(new Set(candidates));
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): EnvConfig {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const data = result.data;

  // Prefer JWT_ACCESS_SECRET; accept legacy JWT_SECRET env var only if provided (never hardcoded).
  const jwtSecret = data.JWT_ACCESS_SECRET || data.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error(
      "Invalid environment configuration: JWT_ACCESS_SECRET (or JWT_SECRET) is required"
    );
  }
  const minSecretLen = data.NODE_ENV === "production" ? 32 : 16;
  if (jwtSecret.length < minSecretLen) {
    throw new Error(
      `Invalid environment configuration: JWT_ACCESS_SECRET must be at least ${minSecretLen} characters in ${data.NODE_ENV}`
    );
  }
  const csrfSecret = data.CSRF_SECRET || undefined;
  if (csrfSecret && csrfSecret.length < minSecretLen) {
    throw new Error(
      `Invalid environment configuration: CSRF_SECRET must be at least ${minSecretLen} characters in ${data.NODE_ENV}`
    );
  }

  const jwtAccessExpiresIn =
    data.JWT_ACCESS_EXPIRES_IN || data.JWT_EXPIRES_IN || "15m";
  // Validate duration strings fail-fast
  parseDurationToMs(jwtAccessExpiresIn);
  const refreshTokenTtlMs = parseDurationToMs(data.REFRESH_TOKEN_EXPIRES_IN);
  const passwordResetTtlMs = parseDurationToMs(data.PASSWORD_RESET_EXPIRES_IN);
  const emailVerificationTtlMs = parseDurationToMs(
    data.EMAIL_VERIFICATION_EXPIRES_IN
  );

  const cookieSecure = parseBooleanFlag(
    data.COOKIE_SECURE,
    data.NODE_ENV === "production"
  );
  if (data.NODE_ENV === "production" && !cookieSecure) {
    throw new Error(
      "Invalid environment configuration: COOKIE_SECURE must be true in production"
    );
  }
  if (data.COOKIE_SAME_SITE === "none" && !cookieSecure) {
    throw new Error(
      "Invalid environment configuration: COOKIE_SAME_SITE=none requires COOKIE_SECURE=true"
    );
  }

  const cookieDomain = data.COOKIE_DOMAIN || undefined;
  if (cookieDomain && !/^\.?[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(cookieDomain)) {
    throw new Error(
      "Invalid environment configuration: COOKIE_DOMAIN must be a valid hostname (prefer omitting for host-only cookies)"
    );
  }
  for (const [label, name] of [
    ["COOKIE_NAME", data.COOKIE_NAME],
    ["CSRF_COOKIE_NAME", data.CSRF_COOKIE_NAME],
  ] as const) {
    if (name.startsWith("__Host-") && (!cookieSecure || cookieDomain)) {
      throw new Error(
        `Invalid environment configuration: ${label} using __Host- prefix requires COOKIE_SECURE=true and no COOKIE_DOMAIN`
      );
    }
    if (name.startsWith("__Secure-") && !cookieSecure) {
      throw new Error(
        `Invalid environment configuration: ${label} using __Secure- prefix requires COOKIE_SECURE=true`
      );
    }
  }

  const requireEmailVerification = parseBooleanFlag(
    data.REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN,
    true
  );

  const enableDevEmailOutbox = parseBooleanFlag(
    data.ENABLE_DEV_EMAIL_OUTBOX,
    false
  );
  if (data.NODE_ENV === "production" && enableDevEmailOutbox) {
    throw new Error(
      "Invalid environment configuration: ENABLE_DEV_EMAIL_OUTBOX cannot be enabled in production"
    );
  }

  let emailProvider: "disabled" | "smtp" = data.EMAIL_PROVIDER;
  let smtpHost: string | undefined = data.SMTP_HOST || undefined;
  let smtpPort: number | undefined = data.SMTP_PORT;
  let smtpSecure: boolean | undefined =
    data.SMTP_SECURE !== undefined && data.SMTP_SECURE !== ""
      ? parseBooleanFlag(data.SMTP_SECURE, smtpPort === 465)
      : undefined;
  let smtpUser: string | undefined = data.SMTP_USER || undefined;
  let smtpPass: string | undefined = data.SMTP_PASS || undefined;
  let emailFrom: string | undefined = data.EMAIL_FROM || undefined;

  // In local development ONLY, if EMAIL_PROVIDER was not explicitly set in env
  // and a Windows DPAPI local secrets file exists, decrypt and load it at runtime.
  // Never consulted in production or test modes; never silently falls back on error.
  const emailProviderExplicit =
    typeof source.EMAIL_PROVIDER === "string" &&
    source.EMAIL_PROVIDER.trim() !== "";
  if (
    data.NODE_ENV === "development" &&
    !emailProviderExplicit &&
    hasSavedSmtpCredentials()
  ) {
    const saved = loadSmtpCredentials();
    if (saved) {
      emailProvider = "smtp";
      smtpHost = saved.host;
      smtpPort = saved.port;
      smtpSecure = saved.secure;
      smtpUser = saved.user;
      smtpPass = saved.pass;
      emailFrom = saved.from;
    }
  }

  if (emailProvider === "smtp") {
    const missing: string[] = [];
    if (!smtpHost) missing.push("SMTP_HOST");
    if (!smtpPort) missing.push("SMTP_PORT");
    if (!smtpUser) missing.push("SMTP_USER");
    if (!smtpPass) missing.push("SMTP_PASS");
    if (!emailFrom) missing.push("EMAIL_FROM");

    if (missing.length > 0) {
      throw new Error(
        `Invalid environment configuration: EMAIL_PROVIDER=smtp requires ${missing.join(", ")}`
      );
    }

    if (/[\s\r\n\u0000-\u001F]/.test(smtpHost!)) {
      throw new Error(
        "Invalid environment configuration: SMTP_HOST must not contain whitespace or control characters"
      );
    }
    if (/[\r\n\u0000-\u001F]/.test(emailFrom!)) {
      throw new Error(
        "Invalid environment configuration: EMAIL_FROM must not contain CR/LF or control characters"
      );
    }
    // Accept either `user@domain.tld` or `Display Name <user@domain.tld>`.
    const plainEmail = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
    const displayEmail = /^[^<>\r\n]+<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$/;
    if (!plainEmail.test(emailFrom!) && !displayEmail.test(emailFrom!)) {
      throw new Error(
        "Invalid environment configuration: EMAIL_FROM must be a valid email or 'Name <email>' format"
      );
    }
    if (smtpSecure === undefined) {
      smtpSecure = smtpPort === 465;
    }
  }

  const corsAllowedOrigins = parseAllowedOrigins(
    data.CLIENT_URL,
    data.CORS_ALLOWED_ORIGINS
  );
  const defaultLogLevel =
    data.NODE_ENV === "test"
      ? "silent"
      : data.NODE_ENV === "production"
        ? "info"
        : "debug";

  return {
    NODE_ENV: data.NODE_ENV,
    PORT: data.PORT,
    MONGODB_URI: data.MONGODB_URI,
    CLIENT_URL: data.CLIENT_URL,
    corsAllowedOrigins,
    LOG_LEVEL: data.LOG_LEVEL ?? defaultLogLevel,
    RATE_LIMIT_WINDOW_MS: data.RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_MAX_REQUESTS: data.RATE_LIMIT_MAX_REQUESTS,
    AUTH_RATE_LIMIT_WINDOW_MS: data.AUTH_RATE_LIMIT_WINDOW_MS,
    AUTH_RATE_LIMIT_MAX_REQUESTS: data.AUTH_RATE_LIMIT_MAX_REQUESTS,
    SHUTDOWN_TIMEOUT_MS: data.SHUTDOWN_TIMEOUT_MS,
    JWT_ACCESS_SECRET: jwtSecret,
    CSRF_SECRET: csrfSecret,
    JWT_ACCESS_EXPIRES_IN: jwtAccessExpiresIn,
    JWT_ISSUER: data.JWT_ISSUER,
    JWT_AUDIENCE: data.JWT_AUDIENCE,
    REFRESH_TOKEN_EXPIRES_IN: data.REFRESH_TOKEN_EXPIRES_IN,
    refreshTokenTtlMs,
    BCRYPT_ROUNDS: data.BCRYPT_ROUNDS,
    COOKIE_NAME: data.COOKIE_NAME,
    CSRF_COOKIE_NAME: data.CSRF_COOKIE_NAME,
    COOKIE_SECURE: cookieSecure,
    COOKIE_SAME_SITE: data.COOKIE_SAME_SITE,
    COOKIE_DOMAIN: cookieDomain,
    REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN: requireEmailVerification,
    passwordResetTtlMs,
    emailVerificationTtlMs,
    EMAIL_PROVIDER: emailProvider,
    SMTP_HOST: smtpHost,
    SMTP_PORT: smtpPort,
    SMTP_SECURE: smtpSecure,
    SMTP_USER: smtpUser,
    SMTP_PASS: smtpPass,
    EMAIL_FROM: emailFrom,
    SMTP_CONNECTION_TIMEOUT_MS: data.SMTP_CONNECTION_TIMEOUT_MS,
    SMTP_SOCKET_TIMEOUT_MS: data.SMTP_SOCKET_TIMEOUT_MS,
    ENABLE_DEV_EMAIL_OUTBOX: enableDevEmailOutbox,
  };
}

export function getEnv(): EnvConfig {
  if (!cachedEnv) {
    cachedEnv = loadEnv();
  }
  return cachedEnv;
}

export function getMongoUri(source: NodeJS.ProcessEnv = process.env): string {
  const parsed = envSchema.shape.MONGODB_URI.safeParse(source.MONGODB_URI);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.message).join("; ");
    throw new Error(`Invalid MONGODB_URI: ${msg}`);
  }
  return parsed.data;
}

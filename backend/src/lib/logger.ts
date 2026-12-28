import pino, { type DestinationStream, type Logger } from "pino";
import pinoHttp from "pino-http";
import type { IncomingMessage, ServerResponse } from "node:http";

const SENSITIVE_FIELD_NAMES = [
  "password",
  "passwordHash",
  "token",
  "accessToken",
  "refreshToken",
  "resetToken",
  "secret",
  "JWT_SECRET",
  "MONGODB_URI",
  "SMTP_PASS",
  "smtpPass",
] as const;

/**
 * Redacts sensitive keys at top-level (depth 1), depth 2 (*.key), and
 * depth 3 (*.*.key), plus HTTP auth/cookie headers, because fast-redact
 * wildcards match exactly one nesting segment per `*`.
 */
export const REDACT_PATHS: string[] = [
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "headers.authorization",
  "headers.cookie",
  "authorization",
  "cookie",
  ...SENSITIVE_FIELD_NAMES,
  ...SENSITIVE_FIELD_NAMES.map((field) => `*.${field}`),
  ...SENSITIVE_FIELD_NAMES.map((field) => `*.*.${field}`),
];

export function createLogger(
  options: {
    level?: string;
    nodeEnv?: string;
    destination?: DestinationStream;
  } = {}
): Logger {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? "development";
  const level =
    options.level ??
    process.env.LOG_LEVEL ??
    (nodeEnv === "test"
      ? "silent"
      : nodeEnv === "production"
        ? "info"
        : "debug");

  const pinoOptions: pino.LoggerOptions = {
    level,
    base: { service: "socialsync-backend" },
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  };

  return options.destination
    ? pino(pinoOptions, options.destination)
    : pino(pinoOptions);
}

export const logger: Logger = createLogger();

/**
 * Structured HTTP request logger omitting request bodies and redacting
 * sensitive headers (Authorization, Cookie, Set-Cookie).
 */
export function createHttpLogger(customLogger: Logger = logger) {
  return pinoHttp({
    logger: customLogger,
    genReqId: (req: IncomingMessage) =>
      (req as IncomingMessage & { requestId?: string }).requestId ?? "",
    serializers: {
      req: (req: IncomingMessage & { requestId?: string }) => ({
        requestId: req.requestId,
        method: req.method,
        url: req.url,
      }),
      res: (res: ServerResponse) => ({
        statusCode: res.statusCode,
      }),
    },
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) return "error";
      if (res.statusCode >= 400) return "warn";
      return "info";
    },
    customSuccessMessage: (req, res) =>
      `${req.method} ${req.url} -> ${res.statusCode}`,
    customErrorMessage: (req, res, err) =>
      `${req.method} ${req.url} -> ${res.statusCode} (${err.message})`,
  });
}

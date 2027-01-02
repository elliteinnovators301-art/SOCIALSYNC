import nodemailer from "nodemailer";
import { loadEnv, type EnvConfig } from "../config/env";
import { logger } from "../lib/logger";

export interface EmailDeliveryResult {
  delivered: boolean;
  provider: string;
}

export interface EmailService {
  sendVerificationEmail(input: {
    to: string;
    fullName: string;
    rawToken: string;
    expiresAt: Date;
  }): Promise<EmailDeliveryResult>;
  sendPasswordResetEmail(input: {
    to: string;
    fullName: string;
    rawToken: string;
    expiresAt: Date;
  }): Promise<EmailDeliveryResult>;
  sendNgoInvitationEmail(input: {
    to: string;
    ngoName: string;
    role: string;
    rawToken: string;
    expiresAt: Date;
    inviterName?: string;
  }): Promise<EmailDeliveryResult>;
}

export interface SmtpMailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface SmtpTransportLike {
  sendMail(message: SmtpMailMessage): Promise<{ accepted?: unknown[] }>;
  verify?(): Promise<unknown>;
}

export interface SmtpVerificationResult {
  ok: boolean;
  errCode?: string;
  responseCode?: number;
}

export interface SmtpEmailServiceConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  clientUrl: string;
  connectionTimeoutMs?: number;
  socketTimeoutMs?: number;
  /** Optional injectable transport for isolated unit testing. */
  transport?: SmtpTransportLike;
}

const SINGLE_RECIPIENT_REGEX = /^[^\s@<>,;\r\n]+@[^\s@<>,;\r\n]+\.[^\s@<>,;\r\n]+$/;
const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000;
const DEFAULT_SOCKET_TIMEOUT_MS = 15_000;

/**
 * Validates a single recipient email address and blocks header-injection
 * characters (CR, LF, NUL, commas, semicolons, angle brackets).
 */
export function isValidRecipientEmail(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 254) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  return SINGLE_RECIPIENT_REGEX.test(trimmed);
}

/** Strips CR/LF and ASCII control characters from header values (Subject/From). */
export function sanitizeHeaderText(value: string, maxLength = 200): string {
  return value.replace(/[\r\n\u0000-\u001F\u007F]+/g, " ").trim().slice(0, maxLength);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildActionUrl(
  clientUrl: string,
  routePath: string,
  rawToken: string
): string {
  const base = clientUrl.trim().replace(/\/+$/, "");
  return `${base}${routePath}?token=${encodeURIComponent(rawToken)}`;
}

function formatExpiry(expiresAt: Date): string {
  return `${expiresAt.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

function wrapHtmlLayout(input: {
  title: string;
  greeting: string;
  bodyParagraph: string;
  ctaLabel: string;
  actionUrl: string;
  expiryText: string;
  securityNotice: string;
}): string {
  const safeTitle = escapeHtml(input.title);
  const safeGreeting = escapeHtml(input.greeting);
  const safeBody = escapeHtml(input.bodyParagraph);
  const safeCta = escapeHtml(input.ctaLabel);
  const safeUrl = escapeHtml(input.actionUrl);
  const safeExpiry = escapeHtml(input.expiryText);
  const safeNotice = escapeHtml(input.securityNotice);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0b1629;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#0b1629;padding:24px 32px;">
              <span style="font-size:20px;font-weight:700;letter-spacing:0.04em;color:#ffffff;">SOCIALSYNC</span>
              <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">Connecting Needs. Creating Impact.</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#0b1629;">${safeTitle}</h1>
              <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#1e293b;">${safeGreeting}</p>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#334155;">${safeBody}</p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
                <tr>
                  <td style="background-color:#0e7f69;border-radius:10px;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">${safeCta}</a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 8px;font-size:12px;color:#475569;">If the button does not work, copy and paste this link into your browser:</p>
              <p style="margin:0 0 20px;font-size:12px;word-break:break-all;color:#0e7f69;">${safeUrl}</p>
              <p style="margin:0 0 16px;font-size:12px;color:#475569;"><strong>Expiration:</strong> This link expires at ${safeExpiry} and can only be used once.</p>
              <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />
              <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">${safeNotice}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function buildVerificationEmailContent(input: {
  fullName: string;
  actionUrl: string;
  expiresAt: Date;
}): { subject: string; text: string; html: string } {
  const safeName = sanitizeHeaderText(input.fullName || "there", 120);
  const expiryText = formatExpiry(input.expiresAt);
  const subject = "Verify your SOCIALSYNC email address";
  const bodyParagraph =
    "Welcome to SOCIALSYNC! Please verify your email address to activate your account and sign in securely.";
  const securityNotice =
    "Security notice: If you did not create a SOCIALSYNC account, you can safely ignore this email. Your email address will not be activated without verification.";

  return {
    subject,
    text: [
      `Hello ${safeName},`,
      "",
      bodyParagraph,
      "",
      `Verify your email: ${input.actionUrl}`,
      "",
      `This link expires at ${expiryText} and can only be used once.`,
      "",
      securityNotice,
    ].join("\n"),
    html: wrapHtmlLayout({
      title: "Verify your email address",
      greeting: `Hello ${safeName},`,
      bodyParagraph,
      ctaLabel: "Verify Email",
      actionUrl: input.actionUrl,
      expiryText,
      securityNotice,
    }),
  };
}

export function buildPasswordResetEmailContent(input: {
  fullName: string;
  actionUrl: string;
  expiresAt: Date;
}): { subject: string; text: string; html: string } {
  const safeName = sanitizeHeaderText(input.fullName || "there", 120);
  const expiryText = formatExpiry(input.expiresAt);
  const subject = "Reset your SOCIALSYNC password";
  const bodyParagraph =
    "We received a request to reset the password for your SOCIALSYNC account. Use the button below to choose a new password.";
  const securityNotice =
    "Security notice: If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged and no sessions will be modified.";

  return {
    subject,
    text: [
      `Hello ${safeName},`,
      "",
      bodyParagraph,
      "",
      `Reset your password: ${input.actionUrl}`,
      "",
      `This link expires at ${expiryText} and can only be used once.`,
      "",
      securityNotice,
    ].join("\n"),
    html: wrapHtmlLayout({
      title: "Reset your password",
      greeting: `Hello ${safeName},`,
      bodyParagraph,
      ctaLabel: "Reset Password",
      actionUrl: input.actionUrl,
      expiryText,
      securityNotice,
    }),
  };
}

export function buildNgoInvitationEmailContent(input: {
  ngoName: string;
  role: string;
  actionUrl: string;
  expiresAt: Date;
  inviterName?: string;
}): { subject: string; text: string; html: string } {
  const safeNgoName = sanitizeHeaderText(input.ngoName, 160);
  const safeRole = sanitizeHeaderText(input.role, 60);
  const safeInviter = input.inviterName
    ? sanitizeHeaderText(input.inviterName, 120)
    : "";
  const expiryText = formatExpiry(input.expiresAt);
  const subject = sanitizeHeaderText(`Invitation to join ${safeNgoName} on SOCIALSYNC`);
  const invitedByClause = safeInviter ? ` by ${safeInviter}` : "";
  const bodyParagraph = `You have been invited${invitedByClause} to join ${safeNgoName} on SOCIALSYNC with the role ${safeRole}. Sign in with your verified email address to review and accept this invitation.`;
  const securityNotice =
    "Security notice: If you were not expecting this invitation, you can safely ignore this email. Do not share this link with anyone.";

  return {
    subject,
    text: [
      "Hello,",
      "",
      bodyParagraph,
      "",
      `Accept invitation: ${input.actionUrl}`,
      "",
      `This link expires at ${expiryText} and can only be used once.`,
      "",
      securityNotice,
    ].join("\n"),
    html: wrapHtmlLayout({
      title: `Join ${safeNgoName}`,
      greeting: "Hello,",
      bodyParagraph,
      ctaLabel: "Accept Invitation",
      actionUrl: input.actionUrl,
      expiryText,
      securityNotice,
    }),
  };
}

/**
 * Safe default email delivery abstraction used when no SMTP/provider is configured.
 * NEVER prints raw tokens, verification links, or reset URLs to logs or responses.
 */
export class DisabledEmailService implements EmailService {
  async sendVerificationEmail(input: {
    to: string;
    fullName: string;
    rawToken: string;
    expiresAt: Date;
  }): Promise<EmailDeliveryResult> {
    logger.warn(
      { purpose: "email_verification", provider: "disabled" },
      "Email provider is disabled; verification email was not sent"
    );
    void input.rawToken;
    return { delivered: false, provider: "disabled" };
  }

  async sendPasswordResetEmail(input: {
    to: string;
    fullName: string;
    rawToken: string;
    expiresAt: Date;
  }): Promise<EmailDeliveryResult> {
    logger.warn(
      { purpose: "password_reset", provider: "disabled" },
      "Email provider is disabled; password reset email was not sent"
    );
    void input.rawToken;
    return { delivered: false, provider: "disabled" };
  }

  async sendNgoInvitationEmail(input: {
    to: string;
    ngoName: string;
    role: string;
    rawToken: string;
    expiresAt: Date;
    inviterName?: string;
  }): Promise<EmailDeliveryResult> {
    logger.warn(
      { purpose: "ngo_invitation", provider: "disabled" },
      "Email provider is disabled; NGO invitation email was not sent"
    );
    void input.rawToken;
    void input.to;
    void input.inviterName;
    return { delivered: false, provider: "disabled" };
  }
}

/**
 * Production-ready SMTP email provider built on Nodemailer.
 *
 * Security invariants:
 * - Never logs SMTP credentials, raw tokens, action URLs, or recipient emails.
 * - Rejects malformed or header-injected recipient addresses before sending.
 * - Enforces TLS (`secure: true` on 465) or required STARTTLS (`requireTLS: true` on 587).
 * - Applies explicit connection/greeting/socket timeouts.
 * - Never falsely reports successful delivery on SMTP failure.
 */
export class SmtpEmailService implements EmailService {
  private readonly from: string;
  private readonly clientUrl: string;
  private readonly transport: SmtpTransportLike;

  constructor(config: SmtpEmailServiceConfig) {
    if (!config.host || !config.port || !config.user || !config.pass || !config.from) {
      throw new Error(
        "SmtpEmailService requires host, port, user, pass, and from configuration"
      );
    }
    if (/[\r\n\u0000-\u001F]/.test(config.from)) {
      throw new Error("SmtpEmailService 'from' header contains invalid characters");
    }

    this.from = sanitizeHeaderText(config.from, 254);
    this.clientUrl = config.clientUrl;
    this.transport =
      config.transport ??
      nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        requireTLS: !config.secure,
        auth: {
          user: config.user,
          pass: config.pass,
        },
        connectionTimeout:
          config.connectionTimeoutMs ?? DEFAULT_CONNECTION_TIMEOUT_MS,
        greetingTimeout:
          config.connectionTimeoutMs ?? DEFAULT_CONNECTION_TIMEOUT_MS,
        socketTimeout: config.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS,
      });
  }

  /**
   * Safely verifies SMTP connectivity and authentication without sending an email
   * or leaking credentials/raw error messages.
   */
  async verifyConnection(): Promise<SmtpVerificationResult> {
    if (typeof this.transport.verify !== "function") {
      return { ok: false, errCode: "VERIFY_UNSUPPORTED" };
    }
    try {
      await this.transport.verify();
      logger.info(
        { provider: "smtp", event: "smtp_verify_success" },
        "SMTP connection and authentication verified"
      );
      return { ok: true };
    } catch (err) {
      const rawCode =
        typeof (err as { code?: unknown })?.code === "string"
          ? (err as { code: string }).code
          : "";
      const errCode = /^[A-Z0-9_]{1,32}$/.test(rawCode) ? rawCode : "UNKNOWN";
      const responseCode =
        typeof (err as { responseCode?: unknown })?.responseCode === "number"
          ? (err as { responseCode: number }).responseCode
          : undefined;
      logger.error(
        {
          provider: "smtp",
          event: "smtp_verify_failed",
          errCode,
          ...(responseCode !== undefined ? { responseCode } : {}),
        },
        "SMTP connection verification failed"
      );
      return {
        ok: false,
        errCode,
        ...(responseCode !== undefined ? { responseCode } : {}),
      };
    }
  }

  private async dispatch(
    purpose:
      | "email_verification"
      | "password_reset"
      | "ngo_invitation"
      | "smoke_test",
    rawTo: string,
    content: { subject: string; text: string; html: string }
  ): Promise<EmailDeliveryResult> {
    if (!isValidRecipientEmail(rawTo)) {
      logger.warn(
        { purpose, provider: "smtp", event: "email_invalid_recipient" },
        "Rejected invalid email recipient before SMTP send"
      );
      return { delivered: false, provider: "smtp_invalid_recipient" };
    }

    const to = rawTo.trim().toLowerCase();
    const subject = sanitizeHeaderText(content.subject, 200);

    try {
      const info = await this.transport.sendMail({
        from: this.from,
        to,
        subject,
        text: content.text,
        html: content.html,
      });

      if (Array.isArray(info?.accepted) && info.accepted.length === 0) {
        logger.warn(
          { purpose, provider: "smtp", event: "email_delivery_rejected" },
          "SMTP server did not accept email recipient"
        );
        return { delivered: false, provider: "smtp_rejected" };
      }

      logger.info(
        { purpose, provider: "smtp", event: "email_delivery_sent" },
        "Outbound email accepted by SMTP server"
      );
      return { delivered: true, provider: "smtp" };
    } catch (err) {
      // Log only an allow-listed error code (e.g., EAUTH, ECONNREFUSED, ETIMEDOUT)
      // — never credentials, raw error message, tokens, action URLs, or addresses.
      const rawCode =
        typeof (err as { code?: unknown })?.code === "string"
          ? (err as { code: string }).code
          : "";
      const errCode = /^[A-Z0-9_]{1,32}$/.test(rawCode) ? rawCode : "UNKNOWN";
      const responseCode =
        typeof (err as { responseCode?: unknown })?.responseCode === "number"
          ? (err as { responseCode: number }).responseCode
          : undefined;
      logger.error(
        {
          purpose,
          provider: "smtp",
          event: "email_delivery_failed",
          errCode,
          ...(responseCode !== undefined ? { responseCode } : {}),
        },
        "SMTP email delivery failed"
      );
      return { delivered: false, provider: "smtp_error" };
    }
  }

  async sendVerificationEmail(input: {
    to: string;
    fullName: string;
    rawToken: string;
    expiresAt: Date;
  }): Promise<EmailDeliveryResult> {
    const actionUrl = buildActionUrl(
      this.clientUrl,
      "/verify-email",
      input.rawToken
    );
    const content = buildVerificationEmailContent({
      fullName: input.fullName,
      actionUrl,
      expiresAt: input.expiresAt,
    });
    return this.dispatch("email_verification", input.to, content);
  }

  async sendPasswordResetEmail(input: {
    to: string;
    fullName: string;
    rawToken: string;
    expiresAt: Date;
  }): Promise<EmailDeliveryResult> {
    const actionUrl = buildActionUrl(
      this.clientUrl,
      "/reset-password",
      input.rawToken
    );
    const content = buildPasswordResetEmailContent({
      fullName: input.fullName,
      actionUrl,
      expiresAt: input.expiresAt,
    });
    return this.dispatch("password_reset", input.to, content);
  }

  async sendNgoInvitationEmail(input: {
    to: string;
    ngoName: string;
    role: string;
    rawToken: string;
    expiresAt: Date;
    inviterName?: string;
  }): Promise<EmailDeliveryResult> {
    const actionUrl = buildActionUrl(
      this.clientUrl,
      "/invitations/accept",
      input.rawToken
    );
    const content = buildNgoInvitationEmailContent({
      ngoName: input.ngoName,
      role: input.role,
      actionUrl,
      expiresAt: input.expiresAt,
      inviterName: input.inviterName,
    });
    return this.dispatch("ngo_invitation", input.to, content);
  }

  /**
   * Sends a single non-sensitive SMTP connectivity test message containing NO
   * authentication tokens or personal data.
   */
  async sendSmokeTestEmail(to: string): Promise<EmailDeliveryResult> {
    const subject = "SOCIALSYNC SMTP configuration test";
    const text = [
      "This is a one-time SMTP connectivity test from your local SOCIALSYNC backend.",
      "No account action is required and no authentication tokens are included.",
    ].join("\n\n");
    const html = wrapHtmlLayout({
      title: "SMTP connection verified",
      greeting: "Hello,",
      bodyParagraph:
        "This is a one-time SMTP connectivity test from your local SOCIALSYNC backend. No account action is required.",
      ctaLabel: "SOCIALSYNC",
      actionUrl: this.clientUrl,
      expiryText: "N/A (no token included)",
      securityNotice:
        "If you did not trigger this local SMTP test, you can safely ignore this message.",
    });
    return this.dispatch("smoke_test", to, { subject, text, html });
  }
}

export type EmailServiceEnv = Partial<
  Pick<
    EnvConfig,
    | "EMAIL_PROVIDER"
    | "CLIENT_URL"
    | "SMTP_HOST"
    | "SMTP_PORT"
    | "SMTP_SECURE"
    | "SMTP_USER"
    | "SMTP_PASS"
    | "EMAIL_FROM"
    | "SMTP_CONNECTION_TIMEOUT_MS"
    | "SMTP_SOCKET_TIMEOUT_MS"
  >
>;

/**
 * Factory selecting `SmtpEmailService` when `EMAIL_PROVIDER=smtp` or
 * `DisabledEmailService` when `EMAIL_PROVIDER=disabled` (default).
 */
export function createEmailService(env?: EmailServiceEnv): EmailService {
  if (env) {
    if (env.EMAIL_PROVIDER !== "smtp") {
      return new DisabledEmailService();
    }
    return new SmtpEmailService({
      host: env.SMTP_HOST ?? "",
      port: env.SMTP_PORT ?? 0,
      secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
      user: env.SMTP_USER ?? "",
      pass: env.SMTP_PASS ?? "",
      from: env.EMAIL_FROM ?? "",
      clientUrl: env.CLIENT_URL ?? "http://localhost:3000",
      connectionTimeoutMs: env.SMTP_CONNECTION_TIMEOUT_MS,
      socketTimeoutMs: env.SMTP_SOCKET_TIMEOUT_MS,
    });
  }

  if (process.env.EMAIL_PROVIDER === "smtp") {
    const loaded = loadEnv();
    return createEmailService(loaded);
  }

  return new DisabledEmailService();
}

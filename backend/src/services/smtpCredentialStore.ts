import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_SMTP_HOST = "smtp.gmail.com";
export const SUPPORTED_GMAIL_PORTS = [465, 587] as const;
const DPAPI_PROTECTION_LABEL = "windows-dpapi-current-user";
const DPAPI_ENTROPY = "SOCIALSYNC-SMTP-DPAPI-V1";
const EMAIL_REGEX = /^[^\s@<>,;\r\n]+@[^\s@<>,;\r\n]+\.[^\s@<>,;\r\n]+$/;
const DISPLAY_EMAIL_REGEX = /^[^<>\r\n]+<[^\s@<>,;\r\n]+@[^\s@<>,;\r\n]+\.[^\s@<>,;\r\n]+>$/;

export interface SmtpSetupInput {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

export interface StoredSmtpEnvelope {
  version: 1;
  protection: typeof DPAPI_PROTECTION_LABEL;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  from: string;
  encryptedPassBase64: string;
  updatedAt: string;
}

export interface LoadedSmtpCredentials {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  updatedAt: string;
}

export interface DpapiProvider {
  protect(plaintext: string): string;
  unprotect(ciphertextBase64: string): string;
}

export interface AclProvider {
  restrictToCurrentUser(targetPath: string, isDirectory: boolean): void;
}

export interface SmtpCredentialStoreDeps {
  filePath?: string;
  dpapi?: DpapiProvider;
  acl?: AclProvider;
  now?: () => Date;
}

/**
 * Stores local development SMTP credentials strictly OUTSIDE the repository
 * (under `%LOCALAPPDATA%\SOCIALSYNC\smtp-credentials.dpapi.json`).
 */
export function getDefaultSmtpSecretsPath(): string {
  const baseDir =
    process.env.LOCALAPPDATA ||
    path.join(os.homedir(), "AppData", "Local");
  return path.join(baseDir, "SOCIALSYNC", "smtp-credentials.dpapi.json");
}

/** Masks an email address for safe terminal diagnostics (e.g., `a***@gmail.com`). */
export function maskEmailAddress(email: string): string {
  const trimmed = email.trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0) return "***";
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  return `${local[0]}***@${domain}`;
}

/** Normalizes Google's spaced 16-char App Password display format (`xxxx xxxx xxxx xxxx`). */
export function normalizeAppPassword(rawPass: string): string {
  return rawPass.replace(/\s+/g, "");
}

export function validateSmtpSetupInput(input: SmtpSetupInput): {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
} {
  const host = (input.host || DEFAULT_SMTP_HOST).trim();
  if (!host || /[\s\r\n\u0000-\u001F]/.test(host) || host.length > 253) {
    throw new Error("SMTP host is invalid");
  }

  const port = Number(input.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP port must be a valid TCP port number");
  }
  const isGmail = host.toLowerCase() === "smtp.gmail.com";
  if (isGmail && !SUPPORTED_GMAIL_PORTS.includes(port as 465 | 587)) {
    throw new Error("Gmail SMTP port must be 465 (TLS) or 587 (STARTTLS)");
  }

  const user = (input.user ?? "").trim().toLowerCase();
  if (!user || user.length > 254 || !EMAIL_REGEX.test(user)) {
    throw new Error("SMTP username must be a valid email address");
  }
  if (isGmail && !user.endsWith("@gmail.com") && !user.endsWith("@googlemail.com")) {
    // Allow Google Workspace custom domains? Better: require valid email and warn in CLI.
  }

  const rawPass = input.pass ?? "";
  if (/[\r\n\u0000-\u001F]/.test(rawPass)) {
    throw new Error("SMTP password contains invalid control characters");
  }
  const pass = isGmail ? normalizeAppPassword(rawPass) : rawPass.trim();
  if (!pass) {
    throw new Error("SMTP App Password is required");
  }
  if (isGmail && pass.length !== 16) {
    throw new Error(
      "Gmail App Password must be 16 characters (spaces optional; do not use your normal Gmail password)"
    );
  }

  const from = (input.from ?? "").trim();
  if (
    !from ||
    from.length > 254 ||
    /[\r\n\u0000-\u001F]/.test(from) ||
    (!EMAIL_REGEX.test(from) && !DISPLAY_EMAIL_REGEX.test(from))
  ) {
    throw new Error(
      "Sender email (EMAIL_FROM) must be a valid email or 'Name <email>' format"
    );
  }

  const secure = port === 465;
  return { host, port, secure, user, pass, from };
}

function getCurrentWindowsAccount(): string {
  const user = process.env.USERNAME?.trim();
  const domain = process.env.USERDOMAIN?.trim();
  if (!user) {
    throw new Error("Unable to determine current Windows user identity");
  }
  return domain ? `${domain}\\${user}` : user;
}

/**
 * Windows DPAPI (`System.Security.Cryptography.ProtectedData`, `CurrentUser` scope).
 * Passes plaintext and ciphertext strictly over stdin/stdout (never CLI args or env vars).
 */
export function createWindowsDpapiProvider(): DpapiProvider {
  if (process.platform !== "win32") {
    throw new Error("Windows DPAPI credential storage is only supported on Windows");
  }

  const protectScript = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$plain = [Console]::In.ReadToEnd()",
    "$bytes = [Text.Encoding]::UTF8.GetBytes($plain)",
    `$entropy = [Text.Encoding]::UTF8.GetBytes('${DPAPI_ENTROPY}')`,
    "$cipher = [Security.Cryptography.ProtectedData]::Protect($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::Out.Write([Convert]::ToBase64String($cipher))",
  ].join("; ");

  const unprotectScript = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$b64 = [Console]::In.ReadToEnd().Trim()",
    "$cipher = [Convert]::FromBase64String($b64)",
    `$entropy = [Text.Encoding]::UTF8.GetBytes('${DPAPI_ENTROPY}')`,
    "$bytes = [Security.Cryptography.ProtectedData]::Unprotect($cipher, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::Out.Write([Text.Encoding]::UTF8.GetString($bytes))",
  ].join("; ");

  return {
    protect(plaintext: string): string {
      const res = spawnSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", protectScript],
        {
          input: plaintext,
          encoding: "utf8",
          windowsHide: true,
          timeout: 10_000,
        }
      );
      if (res.status !== 0 || !res.stdout) {
        throw new Error("Failed to encrypt SMTP password using Windows DPAPI");
      }
      return res.stdout.trim();
    },

    unprotect(ciphertextBase64: string): string {
      const res = spawnSync(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", unprotectScript],
        {
          input: ciphertextBase64,
          encoding: "utf8",
          windowsHide: true,
          timeout: 10_000,
        }
      );
      if (res.status !== 0 || !res.stdout) {
        throw new Error("Failed to decrypt SMTP password using Windows DPAPI");
      }
      return res.stdout;
    },
  };
}

/**
 * Applies restrictive NTFS ACLs using `icacls.exe` so only the current Windows
 * user account has access (inheritance disabled, existing grants replaced).
 */
export function createWindowsAclProvider(): AclProvider {
  if (process.platform !== "win32") {
    throw new Error("Windows ACL enforcement is only supported on Windows");
  }

  return {
    restrictToCurrentUser(targetPath: string, isDirectory: boolean): void {
      const account = getCurrentWindowsAccount();
      const grantSpec = isDirectory
        ? `${account}:(OI)(CI)(F)`
        : `${account}:(R,W)`;
      const res = spawnSync(
        "icacls.exe",
        [targetPath, "/inheritance:r", "/grant:r", grantSpec],
        {
          encoding: "utf8",
          windowsHide: true,
          timeout: 10_000,
        }
      );
      if (res.status !== 0) {
        throw new Error("Failed to apply current-user-only NTFS ACL permissions");
      }
    },
  };
}

export function hasSavedSmtpCredentials(
  deps: Pick<SmtpCredentialStoreDeps, "filePath"> = {}
): boolean {
  const filePath = deps.filePath ?? getDefaultSmtpSecretsPath();
  return fs.existsSync(filePath);
}

export function saveSmtpCredentials(
  input: SmtpSetupInput,
  deps: SmtpCredentialStoreDeps = {}
): {
  filePath: string;
  host: string;
  port: number;
  secure: boolean;
  maskedUser: string;
  protection: typeof DPAPI_PROTECTION_LABEL;
} {
  const validated = validateSmtpSetupInput(input);
  const filePath = deps.filePath ?? getDefaultSmtpSecretsPath();
  const dirPath = path.dirname(filePath);
  const dpapi = deps.dpapi ?? createWindowsDpapiProvider();
  const acl = deps.acl ?? createWindowsAclProvider();
  const nowFn = deps.now ?? (() => new Date());

  const encryptedPassBase64 = dpapi.protect(validated.pass);
  const envelope: StoredSmtpEnvelope = {
    version: 1,
    protection: DPAPI_PROTECTION_LABEL,
    host: validated.host,
    port: validated.port,
    secure: validated.secure,
    user: validated.user,
    from: validated.from,
    encryptedPassBase64,
    updatedAt: nowFn().toISOString(),
  };

  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  acl.restrictToCurrentUser(dirPath, true);

  const tmpPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(envelope, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    acl.restrictToCurrentUser(tmpPath, false);
    fs.renameSync(tmpPath, filePath);
    acl.restrictToCurrentUser(filePath, false);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Best-effort cleanup of temp credential file on write/ACL/rename failure.
      }
    }
    throw err;
  }

  return {
    filePath,
    host: validated.host,
    port: validated.port,
    secure: validated.secure,
    maskedUser: maskEmailAddress(validated.user),
    protection: DPAPI_PROTECTION_LABEL,
  };
}

export function loadSmtpCredentials(
  deps: Pick<SmtpCredentialStoreDeps, "filePath" | "dpapi"> = {}
): LoadedSmtpCredentials | null {
  const filePath = deps.filePath ?? getDefaultSmtpSecretsPath();
  if (!fs.existsSync(filePath)) {
    return null;
  }

  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    throw new Error("Local SMTP credential store file is corrupted or unreadable");
  }

  if (!raw || typeof raw !== "object") {
    throw new Error("Local SMTP credential store format is invalid");
  }

  const envelope = raw as Partial<StoredSmtpEnvelope>;
  if (
    envelope.version !== 1 ||
    envelope.protection !== DPAPI_PROTECTION_LABEL ||
    typeof envelope.encryptedPassBase64 !== "string" ||
    !envelope.encryptedPassBase64.trim() ||
    typeof envelope.host !== "string" ||
    typeof envelope.port !== "number" ||
    typeof envelope.user !== "string" ||
    typeof envelope.from !== "string"
  ) {
    throw new Error("Local SMTP credential store envelope is invalid");
  }

  const dpapi = deps.dpapi ?? createWindowsDpapiProvider();
  const decryptedPass = dpapi.unprotect(envelope.encryptedPassBase64);

  const validated = validateSmtpSetupInput({
    host: envelope.host,
    port: envelope.port,
    user: envelope.user,
    pass: decryptedPass,
    from: envelope.from,
  });

  return {
    ...validated,
    updatedAt:
      typeof envelope.updatedAt === "string"
        ? envelope.updatedAt
        : new Date(0).toISOString(),
  };
}

export function deleteSmtpCredentials(
  deps: Pick<SmtpCredentialStoreDeps, "filePath"> = {}
): boolean {
  const filePath = deps.filePath ?? getDefaultSmtpSecretsPath();
  if (!fs.existsSync(filePath)) {
    return false;
  }
  fs.unlinkSync(filePath);
  return true;
}

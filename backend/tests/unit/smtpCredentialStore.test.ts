import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SmtpEmailService } from "../../src/services/email.service";
import {
  deleteSmtpCredentials,
  loadSmtpCredentials,
  maskEmailAddress,
  normalizeAppPassword,
  saveSmtpCredentials,
  validateSmtpSetupInput,
} from "../../src/services/smtpCredentialStore";

const tempDirs: string[] = [];

function makeTempSecretsFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "socialsync-dpapi-test-"));
  tempDirs.push(dir);
  return path.join(dir, "smtp-credentials.dpapi.json");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on locked temp files.
    }
  }
});

describe("SMTP credential validation & masking", () => {
  it("normalizes Google spaced 16-char App Passwords and derives TLS mode from port", () => {
    expect(normalizeAppPassword("abcd efgh ijkl mnop")).toBe("abcdefghijklmnop");

    const tls = validateSmtpSetupInput({
      host: "smtp.gmail.com",
      port: 465,
      user: "Dev.User@Gmail.com",
      pass: "abcd efgh ijkl mnop",
      from: "SOCIALSYNC <dev.user@gmail.com>",
    });
    expect(tls.secure).toBe(true);
    expect(tls.user).toBe("dev.user@gmail.com");
    expect(tls.pass).toBe("abcdefghijklmnop");

    const starttls = validateSmtpSetupInput({
      host: "smtp.gmail.com",
      port: 587,
      user: "dev.user@gmail.com",
      pass: "abcdefghijklmnop",
      from: "dev.user@gmail.com",
    });
    expect(starttls.secure).toBe(false);
  });

  it("rejects invalid Gmail address, unsupported Gmail port, wrong App Password length, and header injection", () => {
    expect(() =>
      validateSmtpSetupInput({
        host: "smtp.gmail.com",
        port: 465,
        user: "not-an-email",
        pass: "abcdefghijklmnop",
        from: "a@gmail.com",
      })
    ).toThrow(/valid email/i);

    expect(() =>
      validateSmtpSetupInput({
        host: "smtp.gmail.com",
        port: 25,
        user: "dev@gmail.com",
        pass: "abcdefghijklmnop",
        from: "dev@gmail.com",
      })
    ).toThrow(/465.*587/);

    expect(() =>
      validateSmtpSetupInput({
        host: "smtp.gmail.com",
        port: 465,
        user: "dev@gmail.com",
        pass: "shortpass",
        from: "dev@gmail.com",
      })
    ).toThrow(/16 characters/i);

    expect(() =>
      validateSmtpSetupInput({
        host: "smtp.gmail.com",
        port: 465,
        user: "dev@gmail.com",
        pass: "abcd\r\nefghijkl",
        from: "dev@gmail.com",
      })
    ).toThrow(/control characters/i);
  });

  it("masks email addresses safely for terminal output", () => {
    expect(maskEmailAddress("developer@gmail.com")).toBe("d***@gmail.com");
    expect(maskEmailAddress("invalid")).toBe("***");
  });

  it("returns null when no local secrets file exists", () => {
    const filePath = path.join(os.tmpdir(), `missing-${Date.now()}.json`);
    expect(loadSmtpCredentials({ filePath })).toBeNull();
  });

  it("throws a clear sanitized error on corrupted credential store JSON", () => {
    const filePath = makeTempSecretsFile();
    fs.writeFileSync(filePath, "{corrupted-json", "utf8");
    expect(() => loadSmtpCredentials({ filePath })).toThrow(
      /corrupted or unreadable/i
    );
  });
});

describe.skipIf(process.platform !== "win32")(
  "Windows DPAPI encrypted storage & current-user ACL enforcement",
  () => {
    it("encrypts App Password with real Windows DPAPI, restricts NTFS ACLs, never writes plaintext, and feeds mocked SmtpEmailService", async () => {
      const filePath = makeTempSecretsFile();
      const fakeAppPassword = "qwer tyui opas dfgh";
      const normalized = "qwertyuiopasdfgh";

      const saved = saveSmtpCredentials(
        {
          host: "smtp.gmail.com",
          port: 465,
          user: "localdev@gmail.com",
          pass: fakeAppPassword,
          from: "SOCIALSYNC <localdev@gmail.com>",
        },
        { filePath }
      );

      expect(saved.protection).toBe("windows-dpapi-current-user");
      expect(saved.maskedUser).toBe("l***@gmail.com");
      expect(JSON.stringify(saved)).not.toContain(normalized);

      // Plaintext password MUST NOT appear anywhere in the stored file.
      const onDisk = fs.readFileSync(filePath, "utf8");
      expect(onDisk).not.toContain(normalized);
      expect(onDisk).not.toContain(fakeAppPassword);
      expect(onDisk).toContain("windows-dpapi-current-user");

      // Real NTFS ACL must grant current user only (no Everyone or BUILTIN\Users).
      const aclCheck = spawnSync("icacls.exe", [filePath], {
        encoding: "utf8",
        windowsHide: true,
      });
      expect(aclCheck.status).toBe(0);
      const currentUser = (process.env.USERNAME ?? "").trim().toUpperCase();
      expect(currentUser.length).toBeGreaterThan(0);
      expect(aclCheck.stdout.toUpperCase()).toContain(currentUser);
      expect(aclCheck.stdout).not.toMatch(/Everyone|BUILTIN\\Users|Authenticated Users/i);

      // Decrypt cleanly via real Windows DPAPI and send mocked email (no real email sent).
      const loaded = loadSmtpCredentials({ filePath });
      expect(loaded).not.toBeNull();
      expect(loaded?.pass).toBe(normalized);

      const sendMail = vi.fn().mockResolvedValue({ accepted: ["check@example.org"] });
      const svc = new SmtpEmailService({
        ...loaded!,
        clientUrl: "http://localhost:3000",
        transport: { sendMail, verify: vi.fn().mockResolvedValue(true) },
      });

      expect(await svc.verifyConnection()).toEqual({ ok: true });
      expect(await svc.sendSmokeTestEmail("check@example.org")).toEqual({
        delivered: true,
        provider: "smtp",
      });
      expect(sendMail).toHaveBeenCalledTimes(1);

      expect(deleteSmtpCredentials({ filePath })).toBe(true);
      expect(loadSmtpCredentials({ filePath })).toBeNull();
    }, 30_000);
  }
);

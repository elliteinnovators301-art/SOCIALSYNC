import readline from "node:readline";
import {
  DEFAULT_SMTP_HOST,
  maskEmailAddress,
  saveSmtpCredentials,
} from "../services/smtpCredentialStore";

function askVisible(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

/**
 * Reads a secret from stdin WITHOUT echoing characters to the terminal.
 * Falls back cleanly on raw-mode TTYs; refuses non-TTY pipes with an error
 * rather than encouraging secrets on command lines.
 */
function askHidden(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;

    if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
      reject(
        new Error(
          "Interactive TTY required for hidden App Password entry. Run `npm run email:setup` directly in your terminal."
        )
      );
      return;
    }

    stdout.write(promptText);
    const chars: string[] = [];
    const wasRaw = stdin.isRaw;

    const cleanup = () => {
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      stdin.removeListener("data", onData);
    };

    const onData = (buffer: Buffer) => {
      const str = buffer.toString("utf8");
      for (const ch of str) {
        if (ch === "\r" || ch === "\n") {
          stdout.write("\n");
          cleanup();
          resolve(chars.join(""));
          return;
        }
        if (ch === "\u0003") {
          // Ctrl+C
          stdout.write("\n");
          cleanup();
          reject(new Error("Setup cancelled by user"));
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (chars.length > 0) {
            chars.pop();
          }
          continue;
        }
        if (ch >= " ") {
          chars.push(ch);
        }
      }
    };

    stdin.resume();
    stdin.setRawMode(true);
    stdin.on("data", onData);
  });
}

async function main(): Promise<void> {
  console.log("=== SOCIALSYNC Local SMTP Setup (Windows DPAPI CurrentUser) ===");
  console.log(
    "Credentials are encrypted with Windows DPAPI and saved outside the repository."
  );
  console.log(
    "Use a 16-character Google App Password (NEVER your normal Gmail password).\n"
  );

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const rawHost = (
      await askVisible(rl, `SMTP Host [${DEFAULT_SMTP_HOST}]: `)
    ).trim();
    const host = rawHost || DEFAULT_SMTP_HOST;

    const rawPort = (await askVisible(rl, "SMTP Port (465 TLS / 587 STARTTLS) [465]: ")).trim();
    const port = Number(rawPort || "465");

    const user = (await askVisible(rl, "Gmail address (SMTP_USER): ")).trim();
    const rawFrom = (
      await askVisible(rl, `Sender email (EMAIL_FROM) [${user}]: `)
    ).trim();
    const from = rawFrom || user;

    rl.close();

    const pass = await askHidden(
      "Google App Password (hidden, will not echo): "
    );

    const saved = saveSmtpCredentials({ host, port, user, pass, from });

    console.log("\nSMTP credentials saved securely:");
    console.log(`  Store path:  ${saved.filePath}`);
    console.log(`  Protection:  ${saved.protection} (current-user NTFS ACL)`);
    console.log(`  Host/Port:   ${saved.host}:${saved.port} (secure=${saved.secure})`);
    console.log(`  Account:     ${saved.maskedUser}`);
    console.log("\nNext steps:");
    console.log("  1. Run: npm run email:verify");
    console.log("  2. Run: npm run email:test (optional single smoke test)");
  } catch (err) {
    rl.close();
    console.error(
      `Setup failed: ${err instanceof Error ? err.message : "Unknown error"}`
    );
    process.exitCode = 1;
  }
}

void main();

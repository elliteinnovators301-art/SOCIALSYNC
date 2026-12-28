import readline from "node:readline";
import dotenv from "dotenv";
import { loadEnv } from "../config/env";
import {
  isValidRecipientEmail,
  SmtpEmailService,
  createEmailService,
} from "../services/email.service";
import { maskEmailAddress } from "../services/smtpCredentialStore";

function ask(rl: readline.Interface, promptText: string): Promise<string> {
  return new Promise((resolve) => rl.question(promptText, resolve));
}

async function main(): Promise<void> {
  if (!process.stdin.isTTY) {
    console.error(
      "Refusing to send a live test email without interactive authorization in a terminal."
    );
    process.exitCode = 1;
    return;
  }

  dotenv.config({ quiet: true });
  const env = loadEnv();

  if (env.EMAIL_PROVIDER !== "smtp") {
    console.error(
      "SMTP is not configured. Run `npm run email:setup` first."
    );
    process.exitCode = 1;
    return;
  }

  const service = createEmailService(env);
  if (!(service instanceof SmtpEmailService)) {
    console.error("Expected SmtpEmailService");
    process.exitCode = 1;
    return;
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const recipient = (
      await ask(rl, "Authorized test recipient email address: ")
    ).trim();

    if (!isValidRecipientEmail(recipient)) {
      console.error("Invalid recipient email address.");
      process.exitCode = 1;
      return;
    }

    const confirm = (
      await ask(
        rl,
        `Send EXACTLY ONE SMTP smoke-test email to ${maskEmailAddress(recipient)}? (yes/no): `
      )
    )
      .trim()
      .toLowerCase();

    if (confirm !== "yes") {
      console.log("Cancelled — no email was sent.");
      return;
    }

    const verify = await service.verifyConnection();
    if (!verify.ok) {
      console.error(JSON.stringify({ stage: "verify", ...verify }, null, 2));
      process.exitCode = 1;
      return;
    }

    // Send exactly ONE simple smoke-test message containing NO tokens or PII.
    const result = await service.sendSmokeTestEmail(recipient);
    console.log(JSON.stringify({ stage: "send", ...result }, null, 2));
    if (!result.delivered) {
      process.exitCode = 1;
    } else {
      console.log(
        "SMTP server accepted the message. Check Inbox, Spam, and Promotions to confirm receipt."
      );
    }
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(
    `Smoke test failed: ${err instanceof Error ? err.message : "Unknown error"}`
  );
  process.exitCode = 1;
});

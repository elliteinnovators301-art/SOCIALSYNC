import dotenv from "dotenv";
import { loadEnv } from "../config/env";
import {
  createEmailService,
  SmtpEmailService,
} from "../services/email.service";
import { maskEmailAddress } from "../services/smtpCredentialStore";

async function main(): Promise<void> {
  dotenv.config({ quiet: true });
  const env = loadEnv();

  if (env.EMAIL_PROVIDER !== "smtp") {
    console.error(
      "SMTP is not active (EMAIL_PROVIDER is disabled and no local DPAPI credentials are stored)."
    );
    console.error("Run `npm run email:setup` to configure local Gmail SMTP securely.");
    process.exitCode = 1;
    return;
  }

  const service = createEmailService(env);
  if (!(service instanceof SmtpEmailService)) {
    console.error("Expected SmtpEmailService when EMAIL_PROVIDER=smtp");
    process.exitCode = 1;
    return;
  }

  console.log(
    JSON.stringify({
      provider: "smtp",
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      account: env.SMTP_USER ? maskEmailAddress(env.SMTP_USER) : "***",
    })
  );

  const result = await service.verifyConnection();
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(
    `Verification failed: ${err instanceof Error ? err.message : "Unknown error"}`
  );
  process.exitCode = 1;
});

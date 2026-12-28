import bcrypt from "bcrypt";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72; // bcrypt native input limit (avoid silent truncation)

// Dummy hash used to equalize login verification timing when email does not exist.
const TIMING_SAFE_DUMMY_HASH =
  "$2b$10$CwTycUXWue0Thq9StjUM0uJ8u1q1O6vL1yS5z2n5v7o8R3m4p5q6r";

export function isPasswordWithinBcryptLimit(password: string): boolean {
  return Buffer.byteLength(password, "utf8") <= PASSWORD_MAX_BYTES;
}

/**
 * Hashes a plaintext password using bcrypt with the configured work factor.
 * Rejects passwords exceeding bcrypt's 72-byte UTF-8 limit rather than silently truncating.
 */
export async function hashPassword(
  password: string,
  rounds: number
): Promise<string> {
  if (!isPasswordWithinBcryptLimit(password)) {
    throw new RangeError(
      `Password must not exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes`
    );
  }
  return bcrypt.hash(password, rounds);
}

export async function verifyPassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  if (!isPasswordWithinBcryptLimit(password)) {
    return false;
  }
  return bcrypt.compare(password, passwordHash);
}

/** Performs a dummy bcrypt compare when user is not found to reduce timing side-channels. */
export async function consumeDummyPasswordCheck(
  password: string
): Promise<void> {
  if (!isPasswordWithinBcryptLimit(password)) return;
  await bcrypt.compare(password, TIMING_SAFE_DUMMY_HASH);
}

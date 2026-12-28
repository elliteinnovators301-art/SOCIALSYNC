import {
  getUtf8ByteLength,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
} from "../validators/auth.validators";

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too short" | "Weak" | "Fair" | "Good" | "Strong";
  byteLength: number;
  exceedsByteLimit: boolean;
  checks: {
    minLength: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    symbol: boolean;
    withinByteLimit: boolean;
  };
}

export function evaluatePasswordStrength(
  password: string
): PasswordStrengthResult {
  const byteLength = getUtf8ByteLength(password);
  const withinByteLimit = byteLength <= PASSWORD_MAX_BYTES;
  const checks = {
    minLength: password.length >= PASSWORD_MIN_LENGTH,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password),
    withinByteLimit,
  };

  if (!password || !checks.minLength || !withinByteLimit) {
    return {
      score: password.length > 0 && withinByteLimit ? 1 : 0,
      label: password.length > 0 ? "Weak" : "Too short",
      byteLength,
      exceedsByteLimit: !withinByteLimit,
      checks,
    };
  }

  let points = 1;
  if (checks.uppercase && checks.lowercase) points += 1;
  if (checks.number) points += 1;
  if (checks.symbol || password.length >= 12) points += 1;

  const score = Math.min(4, points) as 0 | 1 | 2 | 3 | 4;
  const labels: Record<number, PasswordStrengthResult["label"]> = {
    0: "Too short",
    1: "Weak",
    2: "Fair",
    3: "Good",
    4: "Strong",
  };

  return {
    score,
    label: labels[score],
    byteLength,
    exceedsByteLimit: false,
    checks,
  };
}

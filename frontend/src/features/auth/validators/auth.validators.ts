import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_MAX_BYTES = 72;

const utf8Encoder = new TextEncoder();

export function getUtf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

export function isPasswordWithinBcryptLimit(password: string): boolean {
  return getUtf8ByteLength(password) <= PASSWORD_MAX_BYTES;
}

const emailSchema = z
  .string()
  .trim()
  .min(5, "Please enter a valid email address")
  .max(254, "Email address is too long")
  .email("Please enter a valid email address")
  .transform((value) => value.toLowerCase());

export const passwordPolicySchema = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must be at least ${PASSWORD_MIN_LENGTH} characters`
  )
  .max(
    PASSWORD_MAX_LENGTH,
    `Password must be at most ${PASSWORD_MAX_LENGTH} characters`
  )
  .refine(
    isPasswordWithinBcryptLimit,
    `Password must not exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes`
  );

export const tokenSchema = z
  .string()
  .trim()
  .min(20, "Verification or reset token is invalid or missing")
  .max(256, "Verification or reset token is invalid");

export const loginFormSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, "Password is required")
    .max(PASSWORD_MAX_LENGTH, "Password is too long"),
});

/**
 * Public registration schema matching backend `registerSchema`.
 * Intentionally excludes role, accountStatus, and emailVerified to prevent
 * client-side privilege escalation.
 */
export const registerFormSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(120, "Full name must be at most 120 characters"),
    email: emailSchema,
    phone: z
      .string()
      .trim()
      .optional()
      .refine(
        (v) => !v || (v.length >= 5 && v.length <= 24),
        "Phone number must be between 5 and 24 characters"
      ),
    password: passwordPolicySchema,
    confirmPassword: z.string().min(1, "Please confirm your password"),
    acceptTerms: z.literal(true, {
      error: "Please accept the terms and privacy notice to continue",
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const forgotPasswordFormSchema = z.object({
  email: emailSchema,
});

export const resetPasswordFormSchema = z
  .object({
    token: tokenSchema,
    newPassword: passwordPolicySchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export function isSafeAvatarUrlOrPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.length > 500) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith("/uploads/")) {
    if (trimmed.includes("\\") || trimmed.includes("..")) return false;
    const rest = trimmed.slice("/uploads/".length);
    if (!rest || rest.startsWith("/")) return false;
    return /^[A-Za-z0-9._\-/]+$/.test(rest);
  }
  if (trimmed.startsWith("//") || trimmed.startsWith("/")) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export const profileFormSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters")
    .max(120, "Full name must be at most 120 characters"),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => !v || (v.length >= 5 && v.length <= 24),
      "Phone number must be between 5 and 24 characters"
    ),
  avatarUrl: z
    .string()
    .trim()
    .refine(
      isSafeAvatarUrlOrPath,
      "Avatar URL must be a valid http(s) URL or a safe /uploads/ path"
    ),
  city: z.string().trim().max(80, "City must be at most 80 characters"),
  state: z.string().trim().max(80, "State must be at most 80 characters"),
  country: z.string().trim().max(80, "Country must be at most 80 characters"),
});

export const changePasswordFormSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "Current password is required")
      .max(PASSWORD_MAX_LENGTH, "Current password is too long"),
    newPassword: passwordPolicySchema,
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from your current password",
    path: ["newPassword"],
  });

export type LoginFormValues = z.infer<typeof loginFormSchema>;
export type RegisterFormValues = z.infer<typeof registerFormSchema>;
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordFormSchema>;
export type ResetPasswordFormValues = z.infer<typeof resetPasswordFormSchema>;
export type ProfileFormValues = z.infer<typeof profileFormSchema>;
export type ChangePasswordFormValues = z.infer<typeof changePasswordFormSchema>;

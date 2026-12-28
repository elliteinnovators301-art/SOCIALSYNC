import { z } from "zod";
import {
  isPasswordWithinBcryptLimit,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
} from "../services/password.service";

const emailField = z
  .string()
  .trim()
  .min(5, "Valid email is required")
  .max(254, "Email is too long")
  .email("Invalid email format")
  .transform((v) => v.toLowerCase());

/**
 * Shared password policy for registration and password reset.
 * Enforces min length and bcrypt's 72-byte UTF-8 ceiling (no silent truncation).
 */
export const passwordField = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must be at least ${PASSWORD_MIN_LENGTH} characters`
  )
  .max(128, "Password is too long")
  .refine(
    isPasswordWithinBcryptLimit,
    `Password must not exceed ${PASSWORD_MAX_BYTES} UTF-8 bytes`
  );

const tokenField = z
  .string()
  .trim()
  .min(20, "Invalid token format")
  .max(256, "Invalid token format");

/**
 * Strict allow-listed registration DTO.
 * Rejects privileged or internal fields (role, emailVerified, passwordHash,
 * refreshSessions, tokenVersion, accountStatus, isDeleted, etc.).
 */
export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(120, "Full name is too long"),
    email: emailField,
    password: passwordField,
    phone: z.string().trim().min(5).max(24).optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailField,
    password: z.string().min(1, "Password is required").max(128),
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: emailField,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    token: tokenField,
    newPassword: passwordField,
  })
  .strict();

export const verifyEmailSchema = z
  .object({
    token: tokenField,
  })
  .strict();

export const resendVerificationSchema = z
  .object({
    email: emailField,
  })
  .strict();

export type RegisterDto = z.infer<typeof registerSchema>;
export type LoginDto = z.infer<typeof loginSchema>;
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailDto = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationDto = z.infer<typeof resendVerificationSchema>;

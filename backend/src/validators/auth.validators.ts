import { z } from "zod";
import {
  isPasswordWithinBcryptLimit,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
} from "../services/password.service";
import { isSafeUrlOrUploadPath } from "../utils/urlValidator";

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
    acceptTerms: z.literal(true, {
      message: "You must accept the data processing terms to register",
    }),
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

const optionalLocationPart = z.string().trim().max(80, "Location field is too long").optional();

/**
 * Strict allow-listed self-service profile update DTO.
 * Rejects protected fields (email, role, accountStatus, emailVerified,
 * passwordHash, tokenVersion, refreshSessions, isDeleted, etc.).
 */
export const updateProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters")
      .max(120, "Full name is too long")
      .optional(),
    phone: z
      .union([
        z.string().trim().min(5, "Phone number must be at least 5 characters").max(24, "Phone number is too long"),
        z.literal(""),
        z.null(),
      ])
      .optional(),
    avatarUrl: z
      .union([
        z
          .string()
          .trim()
          .refine(
            isSafeUrlOrUploadPath,
            "Must be a valid http:// or https:// URL or a safe relative /uploads/ path"
          ),
        z.literal(""),
        z.null(),
      ])
      .optional(),
    location: z
      .object({
        city: optionalLocationPart,
        state: optionalLocationPart,
        country: optionalLocationPart,
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one profile field must be provided",
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, "Current password is required")
      .max(128, "Current password is too long"),
    newPassword: passwordField,
  })
  .strict()
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from your current password",
    path: ["newPassword"],
  });

export type RegisterDto = z.infer<typeof registerSchema>;
export type LoginDto = z.infer<typeof loginSchema>;
export type ForgotPasswordDto = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordDto = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailDto = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationDto = z.infer<typeof resendVerificationSchema>;
export type UpdateProfileDto = z.infer<typeof updateProfileSchema>;
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;

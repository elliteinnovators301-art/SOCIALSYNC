import mongoose, { Types } from "mongoose";
import type { EnvConfig } from "../config/env";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { logger } from "../lib/logger";
import { ConsentRecord } from "../models/ConsentRecord";
import { User, type IRefreshSession, type IUser } from "../models/User";
import type { AuthenticatedUser, SafeUserDto } from "../types/auth.types";
import { ApiError } from "../utils/ApiError";
import { runInTransaction } from "../utils/transaction";
import type {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResendVerificationDto,
  ResetPasswordDto,
  UpdateProfileDto,
  VerifyEmailDto,
} from "../validators/auth.validators";
import { recordAuditLog, type RecordAuditInput } from "./audit.service";
import { DATA_PROCESSING_TERMS_POLICY_VERSION } from "./consent.helper";
import {
  createEmailService,
  type EmailService,
  type EmailServiceEnv,
} from "./email.service";
import type { DevEmailOutbox } from "./devEmailOutbox";
import {
  consumeDummyPasswordCheck,
  hashPassword,
  verifyPassword,
} from "./password.service";
import {
  generateId,
  generateOpaqueToken,
  hashOpaqueToken,
  signAccessToken,
  type TokenEnv,
} from "./token.service";

export const MAX_ACTIVE_SESSIONS = 5;
export const MAX_PREVIOUS_TOKEN_HASHES = 10;

export interface StoredAuthUser extends IUser {
  _id: { toString(): string };
}

/**
 * Narrow repository abstraction defaulting to Mongoose `User` model.
 * Enables deterministic concurrency/rotation/reuse testing without writing
 * dummy records into the development `socialsync_db`.
 */
export interface AuthUserRepository {
  findByEmailForAuth(email: string): Promise<StoredAuthUser | null>;
  findByIdForAuth(id: string): Promise<StoredAuthUser | null>;
  findByIdWithPasswordForAuth(id: string): Promise<StoredAuthUser | null>;
  findByRefreshTokenHash(tokenHash: string): Promise<StoredAuthUser | null>;
  findByPasswordResetTokenHash(tokenHash: string): Promise<StoredAuthUser | null>;
  findByEmailVerificationTokenHash(
    tokenHash: string
  ): Promise<StoredAuthUser | null>;
  createUser(data: {
    fullName: string;
    email: string;
    passwordHash: string;
    phone?: string;
    emailVerificationTokenHash: string;
    emailVerificationExpiresAt: Date;
  }): Promise<StoredAuthUser>;
  addLoginSession(
    userId: string,
    session: IRefreshSession,
    now: Date
  ): Promise<void>;
  /**
   * Atomically rotates an active refresh token hash to `newTokenHash`.
   * Returns updated user if rotation succeeded, or null if the token was
   * already rotated/revoked/expired (prevents concurrent double rotation).
   */
  rotateRefreshSessionAtomically(
    oldTokenHash: string,
    newTokenHash: string,
    newExpiresAt: Date,
    now: Date
  ): Promise<StoredAuthUser | null>;
  revokeSessionFamily(
    userId: string,
    familyId: string,
    now: Date
  ): Promise<void>;
  revokeSessionByTokenHash(userId: string, tokenHash: string): Promise<void>;
  revokeAllSessionsAndBumpTokenVersion(userId: string): Promise<void>;
  setPasswordResetToken(
    userId: string,
    tokenHash: string,
    expiresAt: Date
  ): Promise<void>;
  completePasswordResetAtomically(
    tokenHash: string,
    newPasswordHash: string,
    now: Date
  ): Promise<StoredAuthUser | null>;
  setEmailVerificationToken(
    userId: string,
    tokenHash: string,
    expiresAt: Date
  ): Promise<void>;
  completeEmailVerificationAtomically(
    tokenHash: string,
    now: Date
  ): Promise<StoredAuthUser | null>;
  updateProfile(
    userId: string,
    update: { set: Record<string, unknown>; unset: Record<string, ""> }
  ): Promise<StoredAuthUser | null>;
  changePasswordAtomically(
    userId: string,
    expectedPasswordHash: string,
    newPasswordHash: string
  ): Promise<StoredAuthUser | null>;
}

const AUTH_SECRET_SELECT =
  "+passwordHash +refreshSessions +passwordResetTokenHash +passwordResetExpiresAt +emailVerificationTokenHash +emailVerificationExpiresAt";

export function createMongooseAuthUserRepository(): AuthUserRepository {
  return {
    async findByEmailForAuth(email) {
      return (await User.findOne({ email, isDeleted: false })
        .select(AUTH_SECRET_SELECT)
        .lean()) as unknown as StoredAuthUser | null;
    },
    async findByIdForAuth(id) {
      return (await User.findOne({ _id: id, isDeleted: false })
        .select("+refreshSessions")
        .lean()) as unknown as StoredAuthUser | null;
    },
    async findByIdWithPasswordForAuth(id) {
      return (await User.findOne({ _id: id, isDeleted: false })
        .select("+passwordHash +refreshSessions")
        .lean()) as unknown as StoredAuthUser | null;
    },
    async findByRefreshTokenHash(tokenHash) {
      return (await User.findOne({
        isDeleted: false,
        $or: [
          { "refreshSessions.tokenHash": tokenHash },
          { "refreshSessions.previousTokenHashes": tokenHash },
        ],
      })
        .select("+refreshSessions")
        .lean()) as unknown as StoredAuthUser | null;
    },
    async findByPasswordResetTokenHash(tokenHash) {
      return (await User.findOne({
        passwordResetTokenHash: tokenHash,
        isDeleted: false,
      })
        .select(AUTH_SECRET_SELECT)
        .lean()) as unknown as StoredAuthUser | null;
    },
    async findByEmailVerificationTokenHash(tokenHash) {
      return (await User.findOne({
        emailVerificationTokenHash: tokenHash,
        isDeleted: false,
      })
        .select(AUTH_SECRET_SELECT)
        .lean()) as unknown as StoredAuthUser | null;
    },
    async createUser(data) {
      const created = await User.create({
        fullName: data.fullName,
        email: data.email,
        passwordHash: data.passwordHash,
        phone: data.phone,
        role: "DONOR", // Safe default role; never accept privileged roles from client
        accountStatus: "ACTIVE",
        emailVerified: false,
        emailVerificationTokenHash: data.emailVerificationTokenHash,
        emailVerificationExpiresAt: data.emailVerificationExpiresAt,
        tokenVersion: 0,
        refreshSessions: [],
        isDeleted: false,
      });
      return created.toObject() as unknown as StoredAuthUser;
    },
    async addLoginSession(userId, session, now) {
      // Single atomic aggregation-pipeline update: prune expired/revoked entries,
      // append the new session (preserving insertion order), cap at MAX_ACTIVE_SESSIONS,
      // and update lastLoginAt under one document write lock (AUTH-MONGO-02).
      const cleanSession: IRefreshSession = {
        sessionId: session.sessionId,
        familyId: session.familyId,
        tokenHash: session.tokenHash,
        previousTokenHashes: session.previousTokenHashes,
        expiresAt: session.expiresAt,
        createdAt: session.createdAt,
        ...(session.userAgent !== undefined
          ? { userAgent: session.userAgent }
          : {}),
      };
      await User.updateOne(
        { _id: userId },
        [
          {
            $set: {
              lastLoginAt: now,
              refreshSessions: {
                $slice: [
                  {
                    $concatArrays: [
                      {
                        $filter: {
                          input: { $ifNull: ["$refreshSessions", []] },
                          as: "s",
                          cond: {
                            $and: [
                              { $gt: ["$$s.expiresAt", now] },
                              {
                                $eq: [
                                  { $ifNull: ["$$s.revokedAt", null] },
                                  null,
                                ],
                              },
                            ],
                          },
                        },
                      },
                      [cleanSession],
                    ],
                  },
                  -MAX_ACTIVE_SESSIONS,
                ],
              },
            },
          },
        ],
        { updatePipeline: true }
      );
    },
    async rotateRefreshSessionAtomically(
      oldTokenHash,
      newTokenHash,
      newExpiresAt,
      now
    ) {
      return (await User.findOneAndUpdate(
        {
          isDeleted: false,
          accountStatus: "ACTIVE",
          refreshSessions: {
            $elemMatch: {
              tokenHash: oldTokenHash,
              expiresAt: { $gt: now },
              revokedAt: { $exists: false },
            },
          },
        },
        {
          $set: {
            "refreshSessions.$.tokenHash": newTokenHash,
            "refreshSessions.$.expiresAt": newExpiresAt,
            "refreshSessions.$.lastRotatedAt": now,
          },
          $push: {
            "refreshSessions.$.previousTokenHashes": {
              $each: [oldTokenHash],
              $slice: -MAX_PREVIOUS_TOKEN_HASHES,
            },
          },
        },
        { returnDocument: "after" }
      )
        .select("+refreshSessions")
        .lean()) as unknown as StoredAuthUser | null;
    },
    async revokeSessionFamily(userId, familyId, now) {
      // Atomic and idempotent revocation (AUTH-MONGO-01):
      // Only match and bump tokenVersion when at least one session in the family
      // is still unrevoked, so concurrent reuse-detection races increment
      // tokenVersion at most once per compromised family.
      await User.updateOne(
        {
          _id: userId,
          refreshSessions: {
            $elemMatch: {
              familyId,
              $or: [{ revokedAt: { $exists: false } }, { revokedAt: null }],
            },
          },
        },
        {
          $set: { "refreshSessions.$[s].revokedAt": now },
          $inc: { tokenVersion: 1 },
        },
        {
          arrayFilters: [
            {
              "s.familyId": familyId,
              $or: [
                { "s.revokedAt": { $exists: false } },
                { "s.revokedAt": null },
              ],
            },
          ],
        }
      );
    },
    async revokeSessionByTokenHash(userId, tokenHash) {
      await User.updateOne(
        { _id: userId },
        { $pull: { refreshSessions: { tokenHash } } }
      );
    },
    async revokeAllSessionsAndBumpTokenVersion(userId) {
      await User.updateOne(
        { _id: userId },
        { $set: { refreshSessions: [] }, $inc: { tokenVersion: 1 } }
      );
    },
    async setPasswordResetToken(userId, tokenHash, expiresAt) {
      await User.updateOne(
        { _id: userId },
        {
          $set: {
            passwordResetTokenHash: tokenHash,
            passwordResetExpiresAt: expiresAt,
          },
        }
      );
    },
    async completePasswordResetAtomically(tokenHash, newPasswordHash, now) {
      return (await User.findOneAndUpdate(
        {
          passwordResetTokenHash: tokenHash,
          passwordResetExpiresAt: { $gt: now },
          isDeleted: false,
        },
        {
          $set: {
            passwordHash: newPasswordHash,
            refreshSessions: [],
          },
          $unset: {
            passwordResetTokenHash: "",
            passwordResetExpiresAt: "",
          },
          $inc: { tokenVersion: 1 },
        },
        { returnDocument: "after" }
      ).lean()) as unknown as StoredAuthUser | null;
    },
    async setEmailVerificationToken(userId, tokenHash, expiresAt) {
      await User.updateOne(
        { _id: userId },
        {
          $set: {
            emailVerificationTokenHash: tokenHash,
            emailVerificationExpiresAt: expiresAt,
          },
        }
      );
    },
    async completeEmailVerificationAtomically(tokenHash, now) {
      return (await User.findOneAndUpdate(
        {
          emailVerificationTokenHash: tokenHash,
          emailVerificationExpiresAt: { $gt: now },
          emailVerified: false,
          isDeleted: false,
        },
        {
          $set: { emailVerified: true },
          $unset: {
            emailVerificationTokenHash: "",
            emailVerificationExpiresAt: "",
          },
        },
        { returnDocument: "after" }
      ).lean()) as unknown as StoredAuthUser | null;
    },
    async updateProfile(userId, update) {
      const mongoUpdate: Record<string, unknown> = {};
      if (Object.keys(update.set).length > 0) mongoUpdate.$set = update.set;
      if (Object.keys(update.unset).length > 0) mongoUpdate.$unset = update.unset;
      return (await User.findOneAndUpdate(
        { _id: userId, isDeleted: false },
        mongoUpdate,
        { returnDocument: "after", runValidators: true }
      ).lean()) as unknown as StoredAuthUser | null;
    },
    async changePasswordAtomically(userId, expectedPasswordHash, newPasswordHash) {
      return (await User.findOneAndUpdate(
        {
          _id: userId,
          passwordHash: expectedPasswordHash,
          isDeleted: false,
        },
        {
          $set: {
            passwordHash: newPasswordHash,
            refreshSessions: [],
          },
          $unset: {
            passwordResetTokenHash: "",
            passwordResetExpiresAt: "",
          },
          $inc: { tokenVersion: 1 },
        },
        { returnDocument: "after" }
      ).lean()) as unknown as StoredAuthUser | null;
    },
  };
}

export function toSafeUserDto(user: StoredAuthUser): SafeUserDto {
  return {
    id: user._id.toString(),
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    accountStatus: user.accountStatus,
    emailVerified: user.emailVerified,
    ...(user.phone ? { phone: user.phone } : {}),
    ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    ...(user.location ? { location: user.location } : {}),
    ...(user.lastLoginAt ? { lastLoginAt: user.lastLoginAt } : {}),
    ...(user.createdAt ? { createdAt: user.createdAt } : {}),
  };
}

export type AuthEnv = TokenEnv &
  Pick<
    EnvConfig,
    | "BCRYPT_ROUNDS"
    | "REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN"
    | "passwordResetTtlMs"
    | "emailVerificationTtlMs"
  > &
  EmailServiceEnv;

export interface AuthServiceDeps {
  env: AuthEnv;
  repo?: AuthUserRepository;
  emailService?: EmailService;
  devOutbox?: DevEmailOutbox;
  now?: () => Date;
  auditLogger?: (input: RecordAuditInput) => Promise<void>;
  recordRegistrationConsent?: (input: {
    userId: string;
    consentedAt: Date;
    policyVersion: string;
  }) => Promise<void>;
}

/**
 * Best-effort post-commit audit recorder for auth mutations.
 * Never throws (so an already-committed profile update or password change never
 * returns a misleading 500 or skips cookie clearing) and never logs sensitive data.
 */
async function recordAuthAuditSafe(
  auditLogger: (input: RecordAuditInput) => Promise<void>,
  input: RecordAuditInput
): Promise<void> {
  try {
    await auditLogger(input);
  } catch (err) {
    logger.error(
      {
        event: "auth.audit_log_failed",
        action: input.action,
        entityType: input.entityType,
        ...(typeof input.entityId === "string"
          ? { entityId: input.entityId }
          : {}),
        ...(input.requestId ? { requestId: input.requestId } : {}),
        errName: err instanceof Error ? err.name : "AuditLogError",
      },
      "Post-commit auth audit log write failed"
    );
  }
}

export function createAuthService(deps: AuthServiceDeps) {
  const { env } = deps;
  const repo = deps.repo ?? createMongooseAuthUserRepository();
  const emailService = deps.emailService ?? createEmailService(env);
  const devOutbox = deps.devOutbox;
  const nowFn = deps.now ?? (() => new Date());
  const auditLogger = deps.auditLogger ?? recordAuditLog;
  const usesCustomRepo = Boolean(deps.repo);
  const recordRegistrationConsent = deps.recordRegistrationConsent;

  return {
    repo,

    async register(dto: RegisterDto): Promise<{
      user: SafeUserDto;
      emailDelivery: { delivered: boolean; provider: string };
    }> {
      if (dto.acceptTerms !== true) {
        throw ApiError.badRequest(
          "You must accept the data processing terms to register",
          ERROR_CODES.CONSENT_REQUIRED
        );
      }

      const existing = await repo.findByEmailForAuth(dto.email);
      if (existing) {
        throw ApiError.conflict(
          "Unable to complete registration with the provided details",
          ERROR_CODES.DUPLICATE_KEY
        );
      }

      const passwordHash = await hashPassword(dto.password, env.BCRYPT_ROUNDS);
      const rawVerifyToken = generateOpaqueToken(32);
      const now = nowFn();
      const expiresAt = new Date(now.getTime() + env.emailVerificationTtlMs);
      const emailVerificationTokenHash = hashOpaqueToken(rawVerifyToken);

      let created: StoredAuthUser;
      try {
        if (!usesCustomRepo && !recordRegistrationConsent) {
          // Atomic user + DATA_PROCESSING_TERMS consent creation on MongoDB rs0.
          const tx = await runInTransaction(
            () => mongoose.connection.startSession(),
            async (session) => {
              const [userDoc] = await User.create(
                [
                  {
                    fullName: dto.fullName,
                    email: dto.email,
                    passwordHash,
                    phone: dto.phone,
                    role: "DONOR",
                    accountStatus: "ACTIVE",
                    emailVerified: false,
                    emailVerificationTokenHash,
                    emailVerificationExpiresAt: expiresAt,
                    tokenVersion: 0,
                    refreshSessions: [],
                    isDeleted: false,
                  },
                ],
                { session }
              );
              await ConsentRecord.create(
                [
                  {
                    userId: userDoc._id,
                    consentType: "DATA_PROCESSING_TERMS",
                    status: "GRANTED",
                    policyVersion: DATA_PROCESSING_TERMS_POLICY_VERSION,
                    consentedAt: now,
                    notes: "Accepted during account registration",
                  },
                ],
                { session }
              );
              return userDoc.toObject() as unknown as StoredAuthUser;
            }
          );
          created = tx.value;
        } else {
          created = await repo.createUser({
            fullName: dto.fullName,
            email: dto.email,
            passwordHash,
            phone: dto.phone,
            emailVerificationTokenHash,
            emailVerificationExpiresAt: expiresAt,
          });
          if (recordRegistrationConsent) {
            await recordRegistrationConsent({
              userId: created._id.toString(),
              consentedAt: now,
              policyVersion: DATA_PROCESSING_TERMS_POLICY_VERSION,
            });
          } else {
            await ConsentRecord.create({
              userId: new Types.ObjectId(created._id.toString()),
              consentType: "DATA_PROCESSING_TERMS",
              status: "GRANTED",
              policyVersion: DATA_PROCESSING_TERMS_POLICY_VERSION,
              consentedAt: now,
              notes: "Accepted during account registration",
            });
          }
        }
      } catch (err) {
        const code = (err as { code?: number })?.code;
        if (code === 11000) {
          throw ApiError.conflict(
            "Unable to complete registration with the provided details",
            ERROR_CODES.DUPLICATE_KEY
          );
        }
        throw err;
      }

      const emailDelivery = await emailService.sendVerificationEmail({
        to: created.email,
        fullName: created.fullName,
        rawToken: rawVerifyToken,
        expiresAt,
      });

      devOutbox?.record({
        purpose: "email_verification",
        to: created.email,
        rawToken: rawVerifyToken,
        expiresAt,
      });

      logger.info(
        { event: "auth.register", userId: created._id.toString() },
        "User registered (unverified)"
      );

      return { user: toSafeUserDto(created), emailDelivery };
    },

    async login(
      dto: LoginDto,
      userAgent?: string
    ): Promise<{
      user: SafeUserDto;
      accessToken: string;
      expiresIn: string;
      rawRefreshToken: string;
      sessionId: string;
    }> {
      const user = await repo.findByEmailForAuth(dto.email);
      if (!user) {
        await consumeDummyPasswordCheck(dto.password);
        logger.warn({ event: "auth.login_failed" }, "Login failed");
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Invalid email or password",
          ERROR_CODES.INVALID_CREDENTIALS
        );
      }

      const passwordMatches = await verifyPassword(
        dto.password,
        user.passwordHash
      );
      if (!passwordMatches) {
        logger.warn(
          { event: "auth.login_failed", userId: user._id.toString() },
          "Login failed"
        );
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Invalid email or password",
          ERROR_CODES.INVALID_CREDENTIALS
        );
      }

      if (user.isDeleted || user.accountStatus !== "ACTIVE") {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "Account is not active",
          ERROR_CODES.ACCOUNT_INACTIVE
        );
      }

      if (env.REQUIRE_EMAIL_VERIFICATION_FOR_LOGIN && !user.emailVerified) {
        throw new ApiError(
          HTTP_STATUS.FORBIDDEN,
          "Please verify your email address before logging in",
          ERROR_CODES.EMAIL_NOT_VERIFIED
        );
      }

      const now = nowFn();
      const rawRefreshToken = generateOpaqueToken(48);
      const refreshSession: IRefreshSession = {
        sessionId: generateId(),
        familyId: generateId(),
        tokenHash: hashOpaqueToken(rawRefreshToken),
        previousTokenHashes: [],
        expiresAt: new Date(now.getTime() + env.refreshTokenTtlMs),
        createdAt: now,
        userAgent: userAgent ? userAgent.slice(0, 256) : undefined,
      };

      await repo.addLoginSession(user._id.toString(), refreshSession, now);

      const access = signAccessToken(
        { userId: user._id.toString(), tokenVersion: user.tokenVersion },
        env
      );

      logger.info(
        {
          event: "auth.login_success",
          userId: user._id.toString(),
          sessionId: refreshSession.sessionId,
        },
        "User logged in"
      );

      return {
        user: toSafeUserDto({ ...user, lastLoginAt: now }),
        accessToken: access.token,
        expiresIn: access.expiresIn,
        rawRefreshToken,
        sessionId: refreshSession.sessionId,
      };
    },

    async refresh(rawRefreshToken: string | undefined): Promise<{
      accessToken: string;
      expiresIn: string;
      rawRefreshToken: string;
      sessionId: string;
      user: SafeUserDto;
    }> {
      if (!rawRefreshToken) {
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Refresh token is required",
          ERROR_CODES.UNAUTHENTICATED
        );
      }

      const now = nowFn();
      const oldHash = hashOpaqueToken(rawRefreshToken);
      const newRawRefreshToken = generateOpaqueToken(48);
      const newHash = hashOpaqueToken(newRawRefreshToken);
      const newExpiresAt = new Date(now.getTime() + env.refreshTokenTtlMs);

      const rotatedUser = await repo.rotateRefreshSessionAtomically(
        oldHash,
        newHash,
        newExpiresAt,
        now
      );

      if (rotatedUser) {
        const rotatedSession = rotatedUser.refreshSessions?.find(
          (s) => s.tokenHash === newHash
        );
        if (!rotatedSession) {
          throw new ApiError(
            HTTP_STATUS.UNAUTHORIZED,
            "Invalid refresh session state",
            ERROR_CODES.TOKEN_INVALID
          );
        }
        const access = signAccessToken(
          {
            userId: rotatedUser._id.toString(),
            tokenVersion: rotatedUser.tokenVersion,
          },
          env
        );
        return {
          accessToken: access.token,
          expiresIn: access.expiresIn,
          rawRefreshToken: newRawRefreshToken,
          sessionId: rotatedSession.sessionId,
          user: toSafeUserDto(rotatedUser),
        };
      }

      // Atomic rotation failed — check for reuse of a previously rotated or revoked token.
      const existing = await repo.findByRefreshTokenHash(oldHash);
      if (existing && existing.refreshSessions) {
        const compromised = existing.refreshSessions.find(
          (s) =>
            s.previousTokenHashes?.includes(oldHash) ||
            (s.tokenHash === oldHash && Boolean(s.revokedAt))
        );

        if (compromised) {
          await repo.revokeSessionFamily(
            existing._id.toString(),
            compromised.familyId,
            now
          );
          logger.warn(
            {
              event: "auth.refresh_token_reuse_detected",
              userId: existing._id.toString(),
              familyId: compromised.familyId,
            },
            "Refresh token reuse detected; session family revoked"
          );
          throw new ApiError(
            HTTP_STATUS.UNAUTHORIZED,
            "Refresh token reuse detected; please log in again",
            ERROR_CODES.TOKEN_REUSED
          );
        }

        const expiredSession = existing.refreshSessions.find(
          (s) => s.tokenHash === oldHash && s.expiresAt <= now
        );
        if (expiredSession) {
          throw new ApiError(
            HTTP_STATUS.UNAUTHORIZED,
            "Refresh token expired",
            ERROR_CODES.TOKEN_EXPIRED
          );
        }
      }

      throw new ApiError(
        HTTP_STATUS.UNAUTHORIZED,
        "Invalid refresh token",
        ERROR_CODES.TOKEN_INVALID
      );
    },

    async logout(rawRefreshToken: string | undefined): Promise<void> {
      if (!rawRefreshToken) return;
      const oldHash = hashOpaqueToken(rawRefreshToken);
      const user = await repo.findByRefreshTokenHash(oldHash);
      if (!user) return;
      await repo.revokeSessionByTokenHash(user._id.toString(), oldHash);
      logger.info(
        { event: "auth.logout", userId: user._id.toString() },
        "User logged out"
      );
    },

    async logoutAll(userId: string): Promise<void> {
      await repo.revokeAllSessionsAndBumpTokenVersion(userId);
      logger.info(
        { event: "auth.logout_all", userId },
        "All user sessions revoked"
      );
    },

    async forgotPassword(dto: ForgotPasswordDto): Promise<void> {
      const user = await repo.findByEmailForAuth(dto.email);
      if (!user || user.isDeleted) return;

      const rawToken = generateOpaqueToken(32);
      const expiresAt = new Date(nowFn().getTime() + env.passwordResetTtlMs);
      await repo.setPasswordResetToken(
        user._id.toString(),
        hashOpaqueToken(rawToken),
        expiresAt
      );
      await emailService.sendPasswordResetEmail({
        to: user.email,
        fullName: user.fullName,
        rawToken,
        expiresAt,
      });

      devOutbox?.record({
        purpose: "password_reset",
        to: user.email,
        rawToken,
        expiresAt,
      });
    },

    async resetPassword(dto: ResetPasswordDto): Promise<void> {
      const now = nowFn();
      const tokenHash = hashOpaqueToken(dto.token);
      const newPasswordHash = await hashPassword(
        dto.newPassword,
        env.BCRYPT_ROUNDS
      );

      const updated = await repo.completePasswordResetAtomically(
        tokenHash,
        newPasswordHash,
        now
      );

      if (!updated) {
        throw ApiError.badRequest(
          "Password reset token is invalid or expired",
          ERROR_CODES.TOKEN_INVALID
        );
      }

      devOutbox?.clear(updated.email, "password_reset");

      logger.info(
        { event: "auth.password_reset_completed", userId: updated._id.toString() },
        "Password reset completed and sessions revoked"
      );
    },

    async verifyEmail(dto: VerifyEmailDto): Promise<void> {
      const now = nowFn();
      const tokenHash = hashOpaqueToken(dto.token);
      const updated = await repo.completeEmailVerificationAtomically(
        tokenHash,
        now
      );

      if (!updated) {
        throw ApiError.badRequest(
          "Email verification token is invalid, expired, or already used",
          ERROR_CODES.TOKEN_INVALID
        );
      }

      devOutbox?.clear(updated.email, "email_verification");

      logger.info(
        { event: "auth.email_verified", userId: updated._id.toString() },
        "Email verified"
      );
    },

    async resendVerification(dto: ResendVerificationDto): Promise<void> {
      const user = await repo.findByEmailForAuth(dto.email);
      if (!user || user.isDeleted || user.emailVerified) return;

      const rawToken = generateOpaqueToken(32);
      const expiresAt = new Date(nowFn().getTime() + env.emailVerificationTtlMs);
      await repo.setEmailVerificationToken(
        user._id.toString(),
        hashOpaqueToken(rawToken),
        expiresAt
      );
      await emailService.sendVerificationEmail({
        to: user.email,
        fullName: user.fullName,
        rawToken,
        expiresAt,
      });

      devOutbox?.record({
        purpose: "email_verification",
        to: user.email,
        rawToken,
        expiresAt,
      });
    },

    async getMe(userId: string): Promise<SafeUserDto> {
      const user = await repo.findByIdForAuth(userId);
      if (!user || user.isDeleted) {
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Authenticated user not found",
          ERROR_CODES.UNAUTHENTICATED
        );
      }
      return toSafeUserDto(user);
    },

    async updateMe(input: {
      actor: AuthenticatedUser;
      dto: UpdateProfileDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<SafeUserDto> {
      const setFields: Record<string, unknown> = {};
      const unsetFields: Record<string, ""> = {};
      const updatedFields: string[] = [];

      if (input.dto.fullName !== undefined) {
        setFields.fullName = input.dto.fullName;
        updatedFields.push("fullName");
      }
      if (input.dto.phone !== undefined) {
        if (input.dto.phone === null || input.dto.phone === "") {
          unsetFields.phone = "";
        } else {
          setFields.phone = input.dto.phone;
        }
        updatedFields.push("phone");
      }
      if (input.dto.avatarUrl !== undefined) {
        if (input.dto.avatarUrl === null || input.dto.avatarUrl === "") {
          unsetFields.avatarUrl = "";
        } else {
          setFields.avatarUrl = input.dto.avatarUrl;
        }
        updatedFields.push("avatarUrl");
      }
      if (input.dto.location !== undefined) {
        for (const key of ["city", "state", "country"] as const) {
          const val = input.dto.location[key];
          if (val !== undefined) {
            if (val === "") {
              unsetFields[`location.${key}`] = "";
            } else {
              setFields[`location.${key}`] = val;
            }
            updatedFields.push(`location.${key}`);
          }
        }
      }

      if (updatedFields.length === 0) {
        return this.getMe(input.actor.id);
      }

      const updated = await repo.updateProfile(input.actor.id, {
        set: setFields,
        unset: unsetFields,
      });
      if (!updated) {
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Authenticated user not found",
          ERROR_CODES.UNAUTHENTICATED
        );
      }

      await recordAuthAuditSafe(auditLogger, {
        actor: input.actor,
        action: "USER_PROFILE_UPDATED",
        entityType: "User",
        entityId: updated._id.toString(),
        metadata: { updatedFields },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      return toSafeUserDto(updated);
    },

    async changePassword(input: {
      actor: AuthenticatedUser;
      dto: ChangePasswordDto;
      requestId?: string;
      ipAddress?: string;
    }): Promise<void> {
      const user = await repo.findByIdWithPasswordForAuth(input.actor.id);
      if (!user || user.isDeleted) {
        throw new ApiError(
          HTTP_STATUS.UNAUTHORIZED,
          "Authenticated user not found",
          ERROR_CODES.UNAUTHENTICATED
        );
      }

      const currentMatches = await verifyPassword(
        input.dto.currentPassword,
        user.passwordHash
      );
      if (!currentMatches) {
        throw ApiError.badRequest(
          "Current password is incorrect",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const sameAsCurrent = await verifyPassword(
        input.dto.newPassword,
        user.passwordHash
      );
      if (sameAsCurrent) {
        throw ApiError.badRequest(
          "New password must be different from your current password",
          ERROR_CODES.VALIDATION_ERROR
        );
      }

      const newPasswordHash = await hashPassword(
        input.dto.newPassword,
        env.BCRYPT_ROUNDS
      );

      const updated = await repo.changePasswordAtomically(
        input.actor.id,
        user.passwordHash,
        newPasswordHash
      );
      if (!updated) {
        throw ApiError.conflict(
          "Password was updated concurrently; please sign in again",
          ERROR_CODES.CONFLICT
        );
      }

      devOutbox?.clear(updated.email, "password_reset");

      await recordAuthAuditSafe(auditLogger, {
        actor: input.actor,
        action: "USER_PASSWORD_CHANGED",
        entityType: "User",
        entityId: updated._id.toString(),
        metadata: { sessionsRevoked: true },
        requestId: input.requestId,
        ipAddress: input.ipAddress,
      });

      logger.info(
        { event: "auth.password_changed", userId: updated._id.toString() },
        "Password changed and all sessions revoked"
      );
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;

import type { EnvConfig } from "../config/env";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import { logger } from "../lib/logger";
import { User, type IRefreshSession, type IUser } from "../models/User";
import type { SafeUserDto } from "../types/auth.types";
import { ApiError } from "../utils/ApiError";
import type {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResendVerificationDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from "../validators/auth.validators";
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
}

export function createAuthService(deps: AuthServiceDeps) {
  const { env } = deps;
  const repo = deps.repo ?? createMongooseAuthUserRepository();
  const emailService = deps.emailService ?? createEmailService(env);
  const devOutbox = deps.devOutbox;
  const nowFn = deps.now ?? (() => new Date());

  return {
    repo,

    async register(dto: RegisterDto): Promise<{
      user: SafeUserDto;
      emailDelivery: { delivered: boolean; provider: string };
    }> {
      const existing = await repo.findByEmailForAuth(dto.email);
      if (existing) {
        throw ApiError.conflict(
          "Unable to complete registration with the provided details",
          ERROR_CODES.DUPLICATE_KEY
        );
      }

      const passwordHash = await hashPassword(dto.password, env.BCRYPT_ROUNDS);
      const rawVerifyToken = generateOpaqueToken(32);
      const expiresAt = new Date(nowFn().getTime() + env.emailVerificationTtlMs);

      let created: StoredAuthUser;
      try {
        created = await repo.createUser({
          fullName: dto.fullName,
          email: dto.email,
          passwordHash,
          phone: dto.phone,
          emailVerificationTokenHash: hashOpaqueToken(rawVerifyToken),
          emailVerificationExpiresAt: expiresAt,
        });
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
  };
}

export type AuthService = ReturnType<typeof createAuthService>;

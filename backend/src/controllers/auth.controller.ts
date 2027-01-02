import type { NextFunction, Request, Response } from "express";
import { HTTP_STATUS } from "../constants/httpStatus";
import type { AuthEnv, AuthService } from "../services/auth.service";
import {
  clearCsrfCookie,
  generateCsrfToken,
  setCsrfCookie,
  type CsrfEnv,
} from "../services/csrf.service";
import {
  clearRefreshCookie,
  getEffectiveRefreshCookieName,
  setRefreshCookie,
} from "../services/token.service";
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

export type AuthControllerEnv = AuthEnv & CsrfEnv;

export function createAuthController(
  authService: AuthService,
  env: AuthControllerEnv
) {
  return {
    async register(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const result = await authService.register(req.body as RegisterDto);
        res.status(HTTP_STATUS.CREATED).json({
          success: true,
          message:
            "Registration completed. Please verify your email address before logging in.",
          requestId: req.requestId,
          data: {
            user: result.user,
            emailDelivery: result.emailDelivery,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async login(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const userAgent =
          typeof req.headers["user-agent"] === "string"
            ? req.headers["user-agent"]
            : undefined;
        const result = await authService.login(req.body as LoginDto, userAgent);
        const csrfToken = generateCsrfToken(result.sessionId, env);

        setRefreshCookie(res, result.rawRefreshToken, env);
        setCsrfCookie(res, csrfToken, env);

        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Login successful",
          requestId: req.requestId,
          data: {
            user: result.user,
            accessToken: result.accessToken,
            expiresIn: result.expiresIn,
            csrfToken,
          },
        });
      } catch (err) {
        next(err);
      }
    },

    async refresh(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const rawCookie = req.cookies?.[getEffectiveRefreshCookieName(env)];
        const result = await authService.refresh(
          typeof rawCookie === "string" ? rawCookie : undefined
        );
        const csrfToken = generateCsrfToken(result.sessionId, env);

        setRefreshCookie(res, result.rawRefreshToken, env);
        setCsrfCookie(res, csrfToken, env);

        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Token refreshed",
          requestId: req.requestId,
          data: {
            user: result.user,
            accessToken: result.accessToken,
            expiresIn: result.expiresIn,
            csrfToken,
          },
        });
      } catch (err) {
        clearRefreshCookie(res, env);
        clearCsrfCookie(res, env);
        next(err);
      }
    },

    async logout(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const rawCookie = req.cookies?.[getEffectiveRefreshCookieName(env)];
        await authService.logout(
          typeof rawCookie === "string" ? rawCookie : undefined
        );
        clearRefreshCookie(res, env);
        clearCsrfCookie(res, env);

        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Logged out successfully",
          requestId: req.requestId,
          data: { loggedOut: true },
        });
      } catch (err) {
        next(err);
      }
    },

    async logoutAll(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        if (req.user) {
          await authService.logoutAll(req.user.id);
        }
        clearRefreshCookie(res, env);
        clearCsrfCookie(res, env);

        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "All sessions revoked successfully",
          requestId: req.requestId,
          data: { revokedAll: true },
        });
      } catch (err) {
        next(err);
      }
    },

    async forgotPassword(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        await authService.forgotPassword(req.body as ForgotPasswordDto);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message:
            "If an account exists for that email, password reset instructions have been queued.",
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },

    async resetPassword(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        await authService.resetPassword(req.body as ResetPasswordDto);
        clearRefreshCookie(res, env);
        clearCsrfCookie(res, env);

        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Password reset successful. Please log in again.",
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },

    async verifyEmail(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        await authService.verifyEmail(req.body as VerifyEmailDto);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Email verified successfully",
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },

    async resendVerification(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        await authService.resendVerification(req.body as ResendVerificationDto);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message:
            "If an eligible unverified account exists, a verification message has been queued.",
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },

    async me(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const user = await authService.getMe(req.user!.id);
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Authenticated user retrieved",
          requestId: req.requestId,
          data: { user },
        });
      } catch (err) {
        next(err);
      }
    },

    async updateMe(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const user = await authService.updateMe({
          actor: req.user!,
          dto: req.body as UpdateProfileDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Profile updated successfully",
          requestId: req.requestId,
          data: { user },
        });
      } catch (err) {
        next(err);
      }
    },

    async changePassword(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        await authService.changePassword({
          actor: req.user!,
          dto: req.body as ChangePasswordDto,
          requestId: req.requestId,
          ipAddress: req.ip,
        });
        clearRefreshCookie(res, env);
        clearCsrfCookie(res, env);

        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Password changed successfully. Please sign in again.",
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  };
}

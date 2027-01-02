import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import {
  createAuthController,
  type AuthControllerEnv,
} from "../controllers/auth.controller";
import { createAuthenticateMiddleware } from "../middleware/authenticate";
import { createCsrfProtection } from "../middleware/csrfProtection";
import { validateRequest } from "../middleware/validate";
import { createAuthService, type AuthServiceDeps } from "../services/auth.service";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyEmailSchema,
} from "../validators/auth.validators";

export interface CreateAuthRouterOptions extends AuthServiceDeps {
  env: AuthControllerEnv & {
    AUTH_RATE_LIMIT_WINDOW_MS: number;
    AUTH_RATE_LIMIT_MAX_REQUESTS: number;
  };
}

function createAuthRateLimiter(windowMs: number, maxRequests: number) {
  return rateLimit({
    windowMs,
    limit: maxRequests,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(HTTP_STATUS.TOO_MANY_REQUESTS).json({
        success: false,
        message: "Too many authentication attempts, please try again later",
        requestId: req.requestId,
        code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
        errors: [],
      });
    },
  });
}

export function createAuthRouter(options: CreateAuthRouterOptions): Router {
  const router = Router();
  const authService = createAuthService(options);
  const controller = createAuthController(authService, options.env);
  const authenticate = createAuthenticateMiddleware(
    options.env,
    authService.repo
  );
  const csrfProtection = createCsrfProtection(options.env, authService.repo);
  const authLimiter = createAuthRateLimiter(
    options.env.AUTH_RATE_LIMIT_WINDOW_MS,
    options.env.AUTH_RATE_LIMIT_MAX_REQUESTS
  );

  router.post(
    "/register",
    authLimiter,
    validateRequest({ body: registerSchema }),
    controller.register
  );
  router.post(
    "/login",
    authLimiter,
    validateRequest({ body: loginSchema }),
    controller.login
  );
  router.post("/refresh", authLimiter, csrfProtection, controller.refresh);
  router.post("/logout", csrfProtection, controller.logout);
  router.post("/logout-all", authenticate, controller.logoutAll);
  router.post(
    "/forgot-password",
    authLimiter,
    validateRequest({ body: forgotPasswordSchema }),
    controller.forgotPassword
  );
  router.post(
    "/reset-password",
    authLimiter,
    validateRequest({ body: resetPasswordSchema }),
    controller.resetPassword
  );
  router.post(
    "/verify-email",
    authLimiter,
    validateRequest({ body: verifyEmailSchema }),
    controller.verifyEmail
  );
  router.post(
    "/resend-verification",
    authLimiter,
    validateRequest({ body: resendVerificationSchema }),
    controller.resendVerification
  );
  router.get("/me", authenticate, controller.me);
  router.patch(
    "/me",
    authenticate,
    validateRequest({ body: updateProfileSchema }),
    controller.updateMe
  );
  router.post(
    "/change-password",
    authLimiter,
    authenticate,
    validateRequest({ body: changePasswordSchema }),
    controller.changePassword
  );

  return router;
}

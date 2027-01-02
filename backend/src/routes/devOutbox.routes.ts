import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { ERROR_CODES, HTTP_STATUS } from "../constants/httpStatus";
import {
  DEV_OUTBOX_PURPOSES,
  type DevEmailOutbox,
  type DevOutboxPurpose,
} from "../services/devEmailOutbox";
import { ApiError } from "../utils/ApiError";

const LOOPBACK_REMOTE_ADDRESSES = new Set([
  "127.0.0.1",
  "::1",
  "::ffff:127.0.0.1",
]);

const devOutboxQuerySchema = z.object({
  email: z
    .string()
    .trim()
    .min(5)
    .max(254)
    .email("Valid email query parameter is required")
    .transform((v) => v.toLowerCase()),
  purpose: z.enum(DEV_OUTBOX_PURPOSES),
  invitationId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, "Invalid invitationId format")
    .optional(),
});

function serializeEntry(entry: {
  purpose: DevOutboxPurpose;
  to: string;
  token: string;
  actionUrl: string;
  expiresAt: Date;
  createdAt: Date;
  ngoName?: string;
  role?: string;
  invitationId?: string;
  tokenVersion?: number;
}) {
  return {
    purpose: entry.purpose,
    to: entry.to,
    token: entry.token,
    actionUrl: entry.actionUrl,
    expiresAt: entry.expiresAt,
    createdAt: entry.createdAt,
    ...(entry.ngoName ? { ngoName: entry.ngoName } : {}),
    ...(entry.role ? { role: entry.role } : {}),
    ...(entry.invitationId ? { invitationId: entry.invitationId } : {}),
    ...(entry.tokenVersion !== undefined
      ? { tokenVersion: entry.tokenVersion }
      : {}),
  };
}

/**
 * Checks direct TCP socket remoteAddress ONLY.
 * Deliberately ignores X-Forwarded-For, X-Real-IP, and Express req.ip so
 * spoofed forwarded headers cannot bypass the loopback restriction.
 */
function requireLoopbackSocket(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  const remoteAddress = req.socket?.remoteAddress ?? "";
  if (!LOOPBACK_REMOTE_ADDRESSES.has(remoteAddress)) {
    next(
      ApiError.forbidden(
        "Development email outbox is accessible only from loopback",
        ERROR_CODES.FORBIDDEN
      )
    );
    return;
  }
  next();
}

export interface CreateDevOutboxRouterOptions {
  outbox: DevEmailOutbox;
}

/**
 * Development-only email outbox retrieval route (`/api/v1/dev/email-outbox`).
 * Must ONLY be mounted when NODE_ENV=development, ENABLE_DEV_EMAIL_OUTBOX=true,
 * and EMAIL_PROVIDER=disabled. Never logs raw tokens or action URLs.
 */
export function createDevOutboxRouter(
  options: CreateDevOutboxRouterOptions
): Router {
  const router = Router();

  // Apply strict no-store headers to ALL outbox responses (success & errors).
  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Pragma", "no-cache");
    next();
  });

  router.get(
    "/email-outbox",
    requireLoopbackSocket,
    (req: Request, res: Response, next: NextFunction) => {
      const parsed = devOutboxQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        next(
          ApiError.badRequest(
            "Valid email and supported purpose (email_verification, password_reset, or ngo_invitation) are required",
            ERROR_CODES.VALIDATION_ERROR,
            parsed.error.issues.map((issue) => ({
              field: ["query", ...issue.path.map(String)].join("."),
              message: issue.message,
            }))
          )
        );
        return;
      }

      const { email, purpose, invitationId } = parsed.data as {
        email: string;
        purpose: DevOutboxPurpose;
        invitationId?: string;
      };

      if (invitationId) {
        if (purpose !== "ngo_invitation") {
          next(
            ApiError.badRequest(
              "invitationId filter is only supported for purpose=ngo_invitation",
              ERROR_CODES.VALIDATION_ERROR
            )
          );
          return;
        }
        const exact = options.outbox.getByInvitationId(invitationId, email);
        if (!exact) {
          next(
            ApiError.notFound(
              "No unexpired development email token found for the specified recipient and invitationId"
            )
          );
          return;
        }
        res.status(HTTP_STATUS.OK).json({
          success: true,
          message: "Development email outbox entry retrieved",
          requestId: req.requestId,
          data: serializeEntry(exact),
        });
        return;
      }

      const entry = options.outbox.getLatest(email, purpose);
      if (!entry) {
        next(
          ApiError.notFound(
            "No unexpired development email token found for the specified recipient and purpose"
          )
        );
        return;
      }

      const allInvitations =
        purpose === "ngo_invitation"
          ? options.outbox.listForRecipient(email, "ngo_invitation")
          : undefined;

      res.status(HTTP_STATUS.OK).json({
        success: true,
        message: "Development email outbox entry retrieved",
        requestId: req.requestId,
        data: {
          ...serializeEntry(entry),
          ...(allInvitations
            ? { entries: allInvitations.map(serializeEntry) }
            : {}),
        },
      });
    }
  );

  return router;
}

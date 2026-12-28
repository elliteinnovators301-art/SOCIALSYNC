import type { AuthenticatedUser } from "./auth.types";
import type { TenantContext } from "./authz.types";

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: AuthenticatedUser;
      /**
       * Server-verified NGO membership context (populated in Subphase 4.4B/4.4C).
       * NEVER populated from client-supplied headers, query params, or request body.
       */
      tenantContext?: TenantContext;
    }
  }
}

export {};

/**
 * Strictly in-memory, short-lived continuation store for unauthenticated
 * NGO invitation links (`/invitations/accept?token=...` -> `/login?next=/invitations/accept`).
 *
 * Security invariants:
 * - Never writes invitation tokens to localStorage, sessionStorage, or cookies.
 * - Never propagates raw invitation tokens through `/login?next=...` URLs.
 * - Auto-expires after 15 minutes and clears on acceptance, cancel, or logout.
 */
const CONTINUATION_TTL_MS = 15 * 60_000;

interface PendingInvitation {
  token: string;
  expiresAt: number;
}

let pendingInvitation: PendingInvitation | null = null;

export function setPendingInvitationToken(
  token: string,
  now: number = Date.now()
): void {
  const cleaned = token.trim();
  if (cleaned.length < 16) {
    return;
  }
  pendingInvitation = {
    token: cleaned,
    expiresAt: now + CONTINUATION_TTL_MS,
  };
}

export function getPendingInvitationToken(
  now: number = Date.now()
): string | null {
  if (!pendingInvitation) {
    return null;
  }
  if (pendingInvitation.expiresAt <= now) {
    pendingInvitation = null;
    return null;
  }
  return pendingInvitation.token;
}

export function clearPendingInvitationToken(): void {
  pendingInvitation = null;
}

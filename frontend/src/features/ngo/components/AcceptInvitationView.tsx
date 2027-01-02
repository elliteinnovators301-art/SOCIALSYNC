"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { buildLoginRedirectUrl } from "@/features/auth/services/redirect";
import { ApiClientError, mapErrorToUserMessage } from "@/lib/api/api-client";
import { humanizeLabel } from "@/lib/format";
import {
  clearPendingInvitationToken,
  getPendingInvitationToken,
  setPendingInvitationToken,
} from "../services/invitation-continuation";
import { ngoApi } from "../services/ngo.api";

type AcceptState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "accepted"; role: string; ngoProfileId: string }
  | {
      kind: "error";
      category:
        | "expired"
        | "revoked"
        | "already_accepted"
        | "invalid"
        | "email_mismatch"
        | "unverified"
        | "other";
      title: string;
      message: string;
    };

function classifyInvitationError(err: unknown): Extract<AcceptState, { kind: "error" }> {
  if (err instanceof ApiClientError) {
    switch (err.code) {
      case "INVITATION_EXPIRED":
        return {
          kind: "error",
          category: "expired",
          title: "Invitation expired",
          message:
            "This invitation link has expired. Ask an NGO Owner or Admin to reissue a new invitation.",
        };
      case "INVITATION_REVOKED":
        return {
          kind: "error",
          category: "revoked",
          title: "Invitation revoked",
          message:
            "This invitation has been revoked by the NGO and can no longer be accepted.",
        };
      case "INVITATION_ALREADY_ACCEPTED":
        return {
          kind: "error",
          category: "already_accepted",
          title: "Invitation already used",
          message:
            "This single-use invitation has already been accepted. Visit your NGO workspace to continue.",
        };
      case "INVITATION_INVALID":
        return {
          kind: "error",
          category: "invalid",
          title: "Invalid invitation",
          message:
            "This invitation link is invalid or malformed. Check the link from your email or ask the NGO to reissue it.",
        };
      case "EMAIL_NOT_VERIFIED":
        return {
          kind: "error",
          category: "unverified",
          title: "Email verification required",
          message:
            "Please verify your email address before accepting this NGO invitation.",
        };
      case "FORBIDDEN":
        return {
          kind: "error",
          category: "email_mismatch",
          title: "Different email account",
          message:
            err.message ||
            "This invitation was issued for a different email address. Sign in with the invited email address.",
        };
      default:
        break;
    }
  }
  return {
    kind: "error",
    category: "other",
    title: "Could not accept invitation",
    message: mapErrorToUserMessage(err),
  };
}

/**
 * Handles both `/invitations/accept` (canonical email URL) and `/accept-invitation`.
 * Never persists raw tokens in localStorage/sessionStorage or logs them.
 */
export function AcceptInvitationView() {
  const { user, isAuthenticated, isInitialized } = useAuth();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlToken = (searchParams.get("token") ?? "").trim();

  const [manualToken, setManualToken] = useState(
    () => urlToken || getPendingInvitationToken() || ""
  );
  const [capturedFromUrl, setCapturedFromUrl] = useState(() =>
    Boolean(urlToken || getPendingInvitationToken())
  );
  const [state, setState] = useState<AcceptState>({ kind: "idle" });
  const submitLockRef = useRef(false);

  useEffect(() => {
    if (urlToken) {
      setManualToken(urlToken);
      setCapturedFromUrl(true);
      if (!isAuthenticated) {
        setPendingInvitationToken(urlToken);
      }
      // Immediately scrub the bearer token from the visible URL (both
      // authenticated and unauthenticated) once captured in memory so it is
      // never retained in browser history or propagated to /login?next=...
      if (isInitialized && typeof window !== "undefined" && pathname) {
        window.history.replaceState(null, "", pathname);
      }
      return;
    }

    if (isInitialized && isAuthenticated) {
      const continued = getPendingInvitationToken();
      if (continued) {
        setManualToken(continued);
        setCapturedFromUrl(true);
      }
    }
  }, [urlToken, isInitialized, isAuthenticated, pathname]);

  const currentToken = manualToken.trim();
  // Never propagate raw invitation tokens through /login?next=... query strings.
  const loginHref = buildLoginRedirectUrl(pathname || "/invitations/accept");

  async function handleAccept(tokenToSubmit: string) {
    const cleaned = tokenToSubmit.trim();
    if (!cleaned || submitLockRef.current) return;

    if (cleaned.length < 16) {
      setState({
        kind: "error",
        category: "invalid",
        title: "Invalid invitation",
        message: "Please provide a valid invitation token.",
      });
      return;
    }

    submitLockRef.current = true;
    setState({ kind: "submitting" });
    try {
      const res = await ngoApi.acceptInvitation(cleaned);
      if (!res.data?.membership) {
        setState({
          kind: "error",
          category: "other",
          title: "Unexpected server response",
          message: "Could not confirm invitation acceptance. Please try again.",
        });
        return;
      }

      setManualToken("");
      setCapturedFromUrl(false);
      clearPendingInvitationToken();
      if (typeof window !== "undefined" && pathname) {
        window.history.replaceState(null, "", pathname);
      }
      setState({
        kind: "accepted",
        role: res.data.membership.role,
        ngoProfileId: res.data.membership.ngoProfileId,
      });
    } catch (err) {
      const classified = classifyInvitationError(err);
      if (
        classified.category === "expired" ||
        classified.category === "revoked" ||
        classified.category === "already_accepted" ||
        classified.category === "invalid"
      ) {
        clearPendingInvitationToken();
      }
      setState(classified);
    } finally {
      submitLockRef.current = false;
    }
  }

  if (!isInitialized) {
    return (
      <div className="flex items-center justify-center rounded-3xl border border-surface-line bg-white p-10 text-sm text-ink-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Checking your session…</span>
      </div>
    );
  }

  if (state.kind === "accepted") {
    return (
      <div
        role="status"
        className="rounded-3xl border border-forest-200 bg-white p-8 text-center space-y-5 shadow-card"
      >
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-forest-50 text-forest-700">
          <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
        </span>
        <div className="space-y-2">
          <h2 className="text-2xl font-bold text-ink-900">
            Invitation accepted
          </h2>
          <p className="text-sm text-ink-600">
            You joined the NGO workspace with role{" "}
            <strong className="text-ink-900">{humanizeLabel(state.role)}</strong>.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Link
            href="/ngo"
            className="inline-flex items-center rounded-xl bg-forest-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
          >
            Open NGO Workspace
          </Link>
          <Link
            href="/account"
            className="inline-flex items-center rounded-xl border border-surface-line bg-white px-6 py-2.5 text-sm font-semibold text-ink-900 hover:bg-surface-soft"
          >
            View My Account
          </Link>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="rounded-3xl border border-surface-line bg-white p-8 text-center space-y-5 shadow-card">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-tealbrand-50 text-tealbrand-700">
          <LogIn className="h-7 w-7" aria-hidden="true" />
        </span>
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-ink-900">
            Sign in to accept your invitation
          </h2>
          <p className="text-sm text-ink-500">
            You must be signed in with the verified email address that received
            this NGO invitation.
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Link
            href={loginHref}
            className="inline-flex items-center gap-2 rounded-xl bg-forest-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-forest-700"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            <span>Sign In to Continue</span>
          </Link>
          <Link
            href="/register"
            className="inline-flex items-center rounded-xl border border-surface-line bg-white px-6 py-2.5 text-sm font-semibold text-ink-900 hover:bg-surface-soft"
          >
            Create Account
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-surface-line bg-white p-6 sm:p-8 space-y-5 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-50 text-forest-700">
          <UserCheck className="h-6 w-6" aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-ink-900">
            Accept NGO Team Invitation
          </h2>
          <p className="text-xs text-ink-500">
            Signed in as <strong className="text-ink-900">{user?.email}</strong>.
            Tokens are never stored in your browser.
          </p>
        </div>
      </div>

      {state.kind === "error" && (
        <div
          role="alert"
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm ${
            state.category === "expired"
              ? "border-amber-200 bg-amber-50 text-amber-900"
              : "border-red-200 bg-red-50 text-red-800"
          }`}
        >
          {state.category === "expired" ? (
            <Clock
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
              aria-hidden="true"
            />
          ) : state.category === "revoked" ||
            state.category === "email_mismatch" ? (
            <ShieldAlert
              className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
              aria-hidden="true"
            />
          ) : (
            <AlertCircle
              className="mt-0.5 h-5 w-5 shrink-0 text-red-600"
              aria-hidden="true"
            />
          )}
          <div className="space-y-0.5">
            <p className="font-semibold">{state.title}</p>
            <p className="text-xs leading-relaxed">{state.message}</p>
          </div>
        </div>
      )}

      {!capturedFromUrl && !urlToken && (
        <div className="space-y-1.5">
          <label
            htmlFor="invitation-token"
            className="block text-sm font-medium text-ink-900"
          >
            Invitation token
          </label>
          <input
            id="invitation-token"
            type="text"
            value={manualToken}
            onChange={(e) => setManualToken(e.target.value)}
            placeholder="Paste your invitation token"
            disabled={state.kind === "submitting"}
            className="w-full rounded-xl border border-surface-line bg-surface-soft px-3.5 py-2.5 text-sm text-ink-900 focus:border-forest-600 focus:bg-white focus:outline-none"
          />
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={!currentToken || state.kind === "submitting"}
          onClick={() => void handleAccept(currentToken)}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-forest-600 px-6 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {state.kind === "submitting" && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          <span>
            {state.kind === "submitting" ? "Accepting…" : "Accept Invitation"}
          </span>
        </button>
        <Link
          href="/account"
          onClick={() => clearPendingInvitationToken()}
          className="inline-flex items-center rounded-xl border border-surface-line bg-white px-5 py-2.5 text-sm font-semibold text-ink-900 hover:bg-surface-soft"
        >
          Cancel
        </Link>
      </div>
    </div>
  );
}

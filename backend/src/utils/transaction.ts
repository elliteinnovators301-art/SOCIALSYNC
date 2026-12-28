import type { ClientSession } from "mongoose";

/**
 * Minimal session contract matching Mongoose/MongoDB driver ClientSession.
 * Kept narrow so non-database unit tests can mock callback retry vs commit behavior.
 */
export interface TransactionSessionLike {
  withTransaction<T>(
    fn: () => Promise<T>,
    options?: TransactionDriverOptions
  ): Promise<T>;
  endSession(): Promise<void>;
}

export interface TransactionDriverOptions {
  readConcern?: { level: "snapshot" | "local" | "majority" };
  writeConcern?: { w: "majority" | number };
  readPreference?: "primary";
  maxCommitTimeMS?: number;
}

export interface RunInTransactionOptions {
  /** Maximum number of times the transaction callback itself may be invoked. */
  maxCallbackAttempts?: number;
  /**
   * Cooperative elapsed-time budget (ms) checked at callback entry BEFORE each
   * attempt executes. NOTE: This does NOT forcibly preempt an already-running
   * MongoDB operation or override internal driver commit-retry waits for
   * UnknownTransactionCommitResult.
   */
  maxElapsedMs?: number;
  /** Passed through to session.withTransaction(). */
  maxCommitTimeMS?: number;
  /** Clock provider for deterministic unit testing. */
  now?: () => number;
}

export interface TransactionExecutionResult<T> {
  value: T;
  callbackAttempts: number;
  elapsedMs: number;
}

export class TransactionGuardError extends Error {
  public readonly code:
    | "TRANSACTION_MAX_ATTEMPTS_EXCEEDED"
    | "TRANSACTION_ELAPSED_TIME_EXCEEDED";
  public readonly callbackAttempts: number;
  public readonly elapsedMs: number;

  constructor(
    code:
      | "TRANSACTION_MAX_ATTEMPTS_EXCEEDED"
      | "TRANSACTION_ELAPSED_TIME_EXCEEDED",
    message: string,
    callbackAttempts: number,
    elapsedMs: number
  ) {
    super(message);
    this.name = "TransactionGuardError";
    this.code = code;
    this.callbackAttempts = callbackAttempts;
    this.elapsedMs = elapsedMs;
  }
}

export const DEFAULT_TRANSACTION_OPTIONS: Required<
  Pick<
    RunInTransactionOptions,
    "maxCallbackAttempts" | "maxElapsedMs" | "maxCommitTimeMS"
  >
> = {
  maxCallbackAttempts: 3,
  maxElapsedMs: 5000,
  maxCommitTimeMS: 10000,
};

/**
 * Single-owner transaction wrapper delegating ALL retry orchestration to the
 * official MongoDB driver's `session.withTransaction()` — NO duplicate outer retry loop.
 *
 * Distinction between retry types:
 * 1. Callback retries (`TransientTransactionError`, e.g., code 112 WriteConflict):
 *    The driver re-invokes the callback body. Our cooperative guard counts each
 *    invocation (`callbackAttempts`) and checks `maxElapsedMs` at entry. Exceeding
 *    either bound throws an unlabeled `TransactionGuardError`, stopping further
 *    driver callback retries immediately.
 * 2. Commit retries (`UnknownTransactionCommitResult`):
 *    Handled internally by `session.withTransaction()` by retrying ONLY the
 *    `commitTransaction` command — the callback body is NOT re-executed for commit
 *    retries. Therefore, `callbackAttempts` does NOT increment during commit retries.
 *
 * Timeout caveat:
 * `maxElapsedMs` is a cooperative guard evaluated on callback entry. It is NOT a
 * strict wall-clock hard timeout on in-flight queries or driver commit retries.
 *
 * Callback purity requirement:
 * Callbacks MUST execute MongoDB operations only (no emails, notifications, or
 * external HTTP calls inside `fn`). Dispatch notifications post-commit.
 */
export async function executeInTransaction<
  TSession extends TransactionSessionLike,
  TResult,
>(
  startSession: () => Promise<TSession>,
  fn: (session: TSession, attempt: number) => Promise<TResult>,
  options: RunInTransactionOptions = {}
): Promise<TransactionExecutionResult<TResult>> {
  const maxCallbackAttempts =
    options.maxCallbackAttempts ??
    DEFAULT_TRANSACTION_OPTIONS.maxCallbackAttempts;
  const maxElapsedMs =
    options.maxElapsedMs ?? DEFAULT_TRANSACTION_OPTIONS.maxElapsedMs;
  const maxCommitTimeMS =
    options.maxCommitTimeMS ?? DEFAULT_TRANSACTION_OPTIONS.maxCommitTimeMS;
  const now = options.now ?? Date.now;

  if (!Number.isInteger(maxCallbackAttempts) || maxCallbackAttempts < 1) {
    throw new RangeError("maxCallbackAttempts must be an integer >= 1");
  }
  if (!Number.isFinite(maxElapsedMs) || maxElapsedMs <= 0) {
    throw new RangeError("maxElapsedMs must be a positive finite number");
  }

  const session = await startSession();
  const startedAt = now();
  let callbackAttempts = 0;
  let capturedValue!: TResult;

  try {
    await session.withTransaction(
      async () => {
        const elapsedBeforeAttempt = now() - startedAt;

        if (callbackAttempts >= maxCallbackAttempts) {
          throw new TransactionGuardError(
            "TRANSACTION_MAX_ATTEMPTS_EXCEEDED",
            `Transaction callback exceeded maxCallbackAttempts (${maxCallbackAttempts}) after ${elapsedBeforeAttempt}ms`,
            callbackAttempts,
            elapsedBeforeAttempt
          );
        }

        if (elapsedBeforeAttempt >= maxElapsedMs) {
          throw new TransactionGuardError(
            "TRANSACTION_ELAPSED_TIME_EXCEEDED",
            `Transaction callback exceeded cooperative maxElapsedMs (${maxElapsedMs}ms) before attempt ${callbackAttempts + 1}`,
            callbackAttempts,
            elapsedBeforeAttempt
          );
        }

        callbackAttempts += 1;
        capturedValue = await fn(session, callbackAttempts);
        return capturedValue;
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary",
        maxCommitTimeMS,
      }
    );

    return {
      value: capturedValue,
      callbackAttempts,
      elapsedMs: now() - startedAt,
    };
  } finally {
    await session.endSession();
  }
}

/**
 * Convenience helper bound to a Mongoose connection's `startSession()`.
 * Note: Multi-document transactions require a MongoDB replica set (e.g. rs0) or mongos.
 */
export async function runInTransaction<TResult>(
  startSession: () => Promise<ClientSession>,
  fn: (session: ClientSession, attempt: number) => Promise<TResult>,
  options?: RunInTransactionOptions
): Promise<TransactionExecutionResult<TResult>> {
  return executeInTransaction(startSession, fn, options);
}

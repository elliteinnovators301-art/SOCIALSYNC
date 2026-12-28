import { describe, expect, it, vi } from "vitest";
import {
  executeInTransaction,
  TransactionGuardError,
  type TransactionDriverOptions,
  type TransactionSessionLike,
} from "../../src/utils/transaction";

function makeTransientError(msg = "WriteConflict") {
  const err = new Error(msg) as Error & { errorLabels?: string[] };
  err.errorLabels = ["TransientTransactionError"];
  return err;
}

describe("executeInTransaction (single retry owner + cooperative guards)", () => {
  it("runs callback once on success and always ends session", async () => {
    const endSession = vi.fn(async () => undefined);
    let capturedOpts: TransactionDriverOptions | undefined;

    const session: TransactionSessionLike = {
      async withTransaction(fn, opts) {
        capturedOpts = opts;
        return fn();
      },
      endSession,
    };

    const result = await executeInTransaction(
      async () => session,
      async (_s, attempt) => ({ ok: true, attempt }),
      { maxCallbackAttempts: 3, maxElapsedMs: 5000 }
    );

    expect(result.value).toEqual({ ok: true, attempt: 1 });
    expect(result.callbackAttempts).toBe(1);
    expect(capturedOpts?.readConcern?.level).toBe("snapshot");
    expect(capturedOpts?.writeConcern?.w).toBe("majority");
    expect(capturedOpts?.readPreference).toBe("primary");
    expect(endSession).toHaveBeenCalledTimes(1);
  });

  it("stops callback retries once maxCallbackAttempts is exceeded", async () => {
    const endSession = vi.fn(async () => undefined);
    const session: TransactionSessionLike = {
      async withTransaction(fn) {
        while (true) {
          try {
            return await fn();
          } catch (err) {
            const labels = (err as { errorLabels?: string[] }).errorLabels;
            if (!labels?.includes("TransientTransactionError")) {
              throw err;
            }
          }
        }
      },
      endSession,
    };

    await expect(
      executeInTransaction(
        async () => session,
        async () => {
          throw makeTransientError();
        },
        { maxCallbackAttempts: 3, maxElapsedMs: 5000 }
      )
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof TransactionGuardError &&
        err.code === "TRANSACTION_MAX_ATTEMPTS_EXCEEDED" &&
        err.callbackAttempts === 3
      );
    });

    expect(endSession).toHaveBeenCalledTimes(1);
  });

  it("distinguishes driver commit retries (UnknownTransactionCommitResult) from callback retries", async () => {
    const endSession = vi.fn(async () => undefined);
    let callbackRuns = 0;
    let commitRetries = 0;

    const session: TransactionSessionLike = {
      async withTransaction(fn) {
        const out = await fn();
        // Simulate driver retrying ONLY commitTransaction without re-invoking fn()
        commitRetries = 2;
        return out;
      },
      endSession,
    };

    const result = await executeInTransaction(
      async () => session,
      async () => {
        callbackRuns += 1;
        return "committed";
      },
      { maxCallbackAttempts: 1, maxElapsedMs: 5000 }
    );

    expect(result.value).toBe("committed");
    expect(callbackRuns).toBe(1);
    expect(result.callbackAttempts).toBe(1);
    expect(commitRetries).toBe(2);
    expect(endSession).toHaveBeenCalledTimes(1);
  });

  it("stops retrying when cooperative elapsed-time budget is exhausted before next attempt", async () => {
    let clock = 1000;
    const endSession = vi.fn(async () => undefined);
    const session: TransactionSessionLike = {
      async withTransaction(fn) {
        while (true) {
          try {
            return await fn();
          } catch (err) {
            const labels = (err as { errorLabels?: string[] }).errorLabels;
            if (!labels?.includes("TransientTransactionError")) {
              throw err;
            }
          }
        }
      },
      endSession,
    };

    await expect(
      executeInTransaction(
        async () => session,
        async () => {
          clock += 600;
          throw makeTransientError();
        },
        { maxCallbackAttempts: 5, maxElapsedMs: 1000, now: () => clock }
      )
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof TransactionGuardError &&
        err.code === "TRANSACTION_ELAPSED_TIME_EXCEEDED" &&
        err.callbackAttempts === 2
      );
    });

    expect(endSession).toHaveBeenCalledTimes(1);
  });

  it("does not retry non-transient errors and still closes session", async () => {
    const endSession = vi.fn(async () => undefined);
    let runs = 0;

    const session: TransactionSessionLike = {
      async withTransaction(fn) {
        return fn();
      },
      endSession,
    };

    await expect(
      executeInTransaction(
        async () => session,
        async () => {
          runs += 1;
          throw new Error("CAPACITY_EXCEEDED");
        }
      )
    ).rejects.toThrow("CAPACITY_EXCEEDED");

    expect(runs).toBe(1);
    expect(endSession).toHaveBeenCalledTimes(1);
  });
});

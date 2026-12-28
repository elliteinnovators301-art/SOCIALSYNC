import { Writable } from "node:stream";
import mongoose from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApp } from "../../src/app";
import { loadEnv } from "../../src/config/env";
import { createLogger } from "../../src/lib/logger";
import { validateRequest } from "../../src/middleware/validate";
import { createShutdownController } from "../../src/server";
import { ApiError } from "../../src/utils/ApiError";

const baseEnv = {
  NODE_ENV: "test" as const,
  corsAllowedOrigins: ["http://localhost:3000"],
  LOG_LEVEL: "silent" as const,
  RATE_LIMIT_WINDOW_MS: 60_000,
  RATE_LIMIT_MAX_REQUESTS: 100,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Phase 4.2 — Environment validation", () => {
  it("loads valid config and derives corsAllowedOrigins from CLIENT_URL", () => {
    const cfg = loadEnv({
      NODE_ENV: "development",
      PORT: "5000",
      MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db?replicaSet=rs0",
      CLIENT_URL: "http://localhost:3000",
      JWT_SECRET: "placeholder_secret_12345",
      JWT_EXPIRES_IN: "15m",
    });
    expect(cfg.corsAllowedOrigins).toEqual(["http://localhost:3000"]);
    expect(cfg.LOG_LEVEL).toBe("debug");
  });

  it("supports comma-separated CORS_ALLOWED_ORIGINS and rejects wildcard/trailing slash", () => {
    const multi = loadEnv({
      MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db",
      CLIENT_URL: "http://localhost:3000",
      CORS_ALLOWED_ORIGINS: "http://localhost:3000, https://app.socialsync.org",
      JWT_SECRET: "placeholder_secret_12345",
    });
    expect(multi.corsAllowedOrigins).toEqual([
      "http://localhost:3000",
      "https://app.socialsync.org",
    ]);

    expect(() =>
      loadEnv({
        MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db",
        CORS_ALLOWED_ORIGINS: "*",
        JWT_SECRET: "placeholder_secret_12345",
      })
    ).toThrow(/CORS origin/);

    expect(() =>
      loadEnv({
        MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db",
        CLIENT_URL: "http://localhost:3000/",
        JWT_SECRET: "placeholder_secret_12345",
      })
    ).toThrow(/CLIENT_URL/);
  });

  it("rejects missing required config, invalid port, and invalid MongoDB URI", () => {
    expect(() => loadEnv({} as NodeJS.ProcessEnv)).toThrow(/MONGODB_URI/);
    expect(() =>
      loadEnv({
        MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db",
        PORT: "99999",
        JWT_SECRET: "placeholder_secret_12345",
      })
    ).toThrow(/PORT/);
    expect(() =>
      loadEnv({
        MONGODB_URI: "mysql://127.0.0.1:3306/socialsync",
        JWT_SECRET: "placeholder_secret_12345",
      })
    ).toThrow(/MONGODB_URI/);
  });
});

describe("Phase 4.2 — Health API", () => {
  it("returns 200 when database is CONNECTED and leaks no secrets", async () => {
    const app = createApp({ env: baseEnv, getDbState: () => "CONNECTED" });
    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      message: "SOCIALSYNC API is healthy",
      data: {
        status: "UP",
        database: "CONNECTED",
        environment: "test",
      },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/mongodb:|JWT|secret/i);
  });

  it("returns 503 when database is DISCONNECTED", async () => {
    const app = createApp({ env: baseEnv, getDbState: () => "DISCONNECTED" });
    const res = await request(app).get("/api/v1/health");

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.status).toBe("DEGRADED");
    expect(res.body.data.database).toBe("DISCONNECTED");
  });
});

describe("Phase 4.2 — Security middleware (Helmet, CORS, limits, rate limit, requestId, sanitize)", () => {
  it("sets Helmet headers and removes x-powered-by", async () => {
    const app = createApp({ env: baseEnv, getDbState: () => "CONNECTED" });
    const res = await request(app).get("/api/v1/health");

    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows configured CORS origins and rejects disallowed origins", async () => {
    const app = createApp({ env: baseEnv, getDbState: () => "CONNECTED" });

    const ok = await request(app)
      .get("/api/v1/health")
      .set("Origin", "http://localhost:3000");
    expect(ok.status).toBe(200);
    expect(ok.headers["access-control-allow-origin"]).toBe(
      "http://localhost:3000"
    );
    expect(ok.headers["access-control-allow-credentials"]).toBe("true");

    const denied = await request(app)
      .get("/api/v1/health")
      .set("Origin", "https://evil.example");
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("CORS_ORIGIN_DENIED");
  });

  it("generates, propagates valid, and replaces malformed X-Request-Id headers", async () => {
    const app = createApp({ env: baseEnv, getDbState: () => "CONNECTED" });

    const generated = await request(app).get("/api/v1/health");
    expect(generated.headers["x-request-id"]).toMatch(
      /^[0-9a-f-]{36}$/i
    );

    const propagated = await request(app)
      .get("/api/v1/health")
      .set("X-Request-Id", "req_valid-12345");
    expect(propagated.headers["x-request-id"]).toBe("req_valid-12345");

    const replaced = await request(app)
      .get("/api/v1/health")
      .set("X-Request-Id", "bad header with spaces " + "x".repeat(80));
    expect(replaced.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("rejects oversized JSON payloads (> 1mb) with 413", async () => {
    const app = createApp({
      env: baseEnv,
      getDbState: () => "CONNECTED",
      mountTestRoutes: (instance) => {
        instance.post("/test-echo", (req, res) => {
          res.json({ ok: true, size: JSON.stringify(req.body).length });
        });
      },
    });

    const big = "a".repeat(1_200_000);
    const res = await request(app).post("/test-echo").send({ data: big });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("enforces global rate limiting while exempting /api/v1/health", async () => {
    const app = createApp({
      env: { ...baseEnv, RATE_LIMIT_MAX_REQUESTS: 2 },
      getDbState: () => "CONNECTED",
      mountTestRoutes: (instance) => {
        instance.get("/test-rl", (_req, res) => res.json({ ok: true }));
      },
    });

    expect((await request(app).get("/test-rl")).status).toBe(200);
    expect((await request(app).get("/test-rl")).status).toBe(200);
    const blocked = await request(app).get("/test-rl");
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMIT_EXCEEDED");

    // Health check stays unthrottled
    expect((await request(app).get("/api/v1/health")).status).toBe(200);
  });

  it("rejects NoSQL operator keys in body/query and preserves legitimate nested JSON values", async () => {
    const app = createApp({
      env: baseEnv,
      getDbState: () => "CONNECTED",
      mountTestRoutes: (instance) => {
        instance.post("/test-echo", (req, res) => res.json({ body: req.body }));
        instance.get("/test-echo", (req, res) => res.json({ query: req.query }));
      },
    });

    const opKey = await request(app)
      .post("/test-echo")
      .send({ filter: { $ne: null } });
    expect(opKey.status).toBe(400);
    expect(opKey.body.code).toBe("INVALID_INPUT_KEY");

    const dotKey = await request(app)
      .post("/test-echo")
      .send({ items: [{ "user.role": "MODERATOR" }] });
    expect(dotKey.status).toBe(400);
    expect(dotKey.body.code).toBe("INVALID_INPUT_KEY");

    const queryOp = await request(app).get("/test-echo?email[$gt]=");
    expect(queryOp.status).toBe(400);
    expect(queryOp.body.code).toBe("INVALID_INPUT_KEY");

    // Legitimate nested values containing $, ., and URLs pass cleanly
    const clean = await request(app)
      .post("/test-echo")
      .send({
        note: "Target is $500.00 — see https://socialsync.example.org/a.png?v=1",
        nested: { tags: ["food.relief", "water"] },
      });
    expect(clean.status).toBe(200);
    expect(clean.body.body.note).toContain("$500.00");
  });
});

describe("Phase 4.2 — Validation & centralized error handling", () => {
  it("validates body, query, and params via Zod middleware", async () => {
    const app = createApp({
      env: baseEnv,
      getDbState: () => "CONNECTED",
      mountTestRoutes: (instance) => {
        instance.post(
          "/test-validate/:id",
          validateRequest({
            params: z.object({ id: z.string().regex(/^[0-9a-f]{24}$/i) }),
            query: z.object({ page: z.coerce.number().int().min(1) }),
            body: z.object({ title: z.string().min(3) }),
          }),
          (req, res) => res.json({ ok: true, body: req.body })
        );
      },
    });

    const bad = await request(app)
      .post("/test-validate/not-an-id?page=0")
      .send({ title: "a" });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe("VALIDATION_ERROR");
    expect(bad.body.errors.length).toBeGreaterThanOrEqual(3);

    const ok = await request(app)
      .post("/test-validate/676d1a001122334455667701?page=1")
      .send({ title: "Clean Water Drive" });
    expect(ok.status).toBe(200);
  });

  it("handles malformed JSON, 404, Mongoose ValidationError, CastError, and duplicate key 11000", async () => {
    const app = createApp({
      env: baseEnv,
      getDbState: () => "CONNECTED",
      mountTestRoutes: (instance) => {
        instance.post("/json", (_req, res) => res.json({ ok: true }));
        instance.get("/err/val", (_req, _res, next) => {
          const e = new mongoose.Error.ValidationError();
          e.addError(
            "email",
            new mongoose.Error.ValidatorError({ message: "Bad email" })
          );
          next(e);
        });
        instance.get("/err/cast", (_req, _res, next) => {
          next(new mongoose.Error.CastError("ObjectId", "bad", "campaignId"));
        });
        instance.get("/err/dup", (_req, _res, next) => {
          next({ code: 11000, keyPattern: { email: 1 } });
        });
        instance.get("/err/unexpected", (_req, _res, next) => {
          next(new Error("boom secret db detail"));
        });
        instance.get("/err/api", (_req, _res, next) => {
          next(ApiError.conflict("Already exists"));
        });
      },
    });

    const badJson = await request(app)
      .post("/json")
      .set("Content-Type", "application/json")
      .send('{"broken":');
    expect(badJson.status).toBe(400);
    expect(badJson.body.code).toBe("INVALID_JSON");

    const notFound = await request(app).get("/does-not-exist");
    expect(notFound.status).toBe(404);
    expect(notFound.body.code).toBe("NOT_FOUND");
    expect(notFound.body.requestId).toBeTruthy();

    expect((await request(app).get("/err/val")).status).toBe(400);
    expect((await request(app).get("/err/cast")).body.code).toBe("INVALID_ID");

    const dup = await request(app).get("/err/dup");
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe("DUPLICATE_KEY");

    expect((await request(app).get("/err/api")).status).toBe(409);

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const prodErr = await request(app).get("/err/unexpected");
      expect(prodErr.status).toBe(500);
      expect(prodErr.body.message).toBe("Internal server error");
      expect(prodErr.body.stack).toBeUndefined();
      expect(JSON.stringify(prodErr.body)).not.toContain("boom secret");
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});

describe("PINO-01 — Sensitive field log redaction", () => {
  it("redacts top-level and nested sensitive fields, headers, and env keys while preserving harmless fields", () => {
    const chunks: string[] = [];
    const destination = new Writable({
      write(chunk, _encoding, cb) {
        chunks.push(chunk.toString());
        cb();
      },
    });

    const testLogger = createLogger({
      level: "info",
      nodeEnv: "production",
      destination,
    });

    const syntheticSecrets = [
      "FAKE_BEARER_VALUE_01",
      "FAKE_COOKIE_VALUE_02",
      "FAKE_SET_COOKIE_03",
      "FAKE_PASSWORD_04",
      "FAKE_PASSWORD_HASH_05",
      "FAKE_TOKEN_06",
      "FAKE_ACCESS_TOKEN_07",
      "FAKE_REFRESH_TOKEN_08",
      "FAKE_RESET_TOKEN_09",
      "FAKE_SECRET_10",
      "FAKE_JWT_SECRET_ENV_11",
      "mongodb://fakeuser:fakepass@example.invalid/db",
      "FAKE_DEEP_PASSWORD_12",
    ];

    testLogger.info(
      {
        requestId: "req-harmless-1234",
        method: "GET",
        statusCode: 200,
        note: "harmless diagnostic message",
        req: {
          headers: {
            authorization: "Bearer FAKE_BEARER_VALUE_01",
            cookie: "sid=FAKE_COOKIE_VALUE_02",
          },
        },
        res: {
          headers: {
            "set-cookie": "socialsync_access=FAKE_SET_COOKIE_03",
          },
        },
        password: "FAKE_PASSWORD_04",
        passwordHash: "FAKE_PASSWORD_HASH_05",
        token: "FAKE_TOKEN_06",
        accessToken: "FAKE_ACCESS_TOKEN_07",
        refreshToken: "FAKE_REFRESH_TOKEN_08",
        resetToken: "FAKE_RESET_TOKEN_09",
        secret: "FAKE_SECRET_10",
        JWT_SECRET: "FAKE_JWT_SECRET_ENV_11",
        MONGODB_URI: "mongodb://fakeuser:fakepass@example.invalid/db",
        nested: {
          user: {
            password: "FAKE_DEEP_PASSWORD_12",
            role: "DONOR",
          },
        },
        user: {
          password: "FAKE_PASSWORD_04",
          displayName: "Asha",
        },
      },
      "redaction-verification"
    );

    const output = chunks.join("");
    const parsed = JSON.parse(output) as Record<string, unknown>;

    // Zero raw synthetic secrets appear anywhere in emitted log line
    for (const value of syntheticSecrets) {
      expect(output).not.toContain(value);
    }

    // Top-level & nested redaction confirmed
    expect(parsed.password).toBe("[REDACTED]");
    expect(parsed.passwordHash).toBe("[REDACTED]");
    expect(parsed.token).toBe("[REDACTED]");
    expect(parsed.accessToken).toBe("[REDACTED]");
    expect(parsed.refreshToken).toBe("[REDACTED]");
    expect(parsed.resetToken).toBe("[REDACTED]");
    expect(parsed.secret).toBe("[REDACTED]");
    expect(parsed.JWT_SECRET).toBe("[REDACTED]");
    expect(parsed.MONGODB_URI).toBe("[REDACTED]");
    expect(
      (parsed.req as { headers: { authorization: string; cookie: string } })
        .headers.authorization
    ).toBe("[REDACTED]");
    expect(
      (parsed.req as { headers: { authorization: string; cookie: string } })
        .headers.cookie
    ).toBe("[REDACTED]");
    expect(
      (parsed.res as { headers: { "set-cookie": string } }).headers[
        "set-cookie"
      ]
    ).toBe("[REDACTED]");
    expect((parsed.user as { password: string }).password).toBe("[REDACTED]");
    expect(
      (parsed.nested as { user: { password: string } }).user.password
    ).toBe("[REDACTED]");

    // Non-sensitive fields remain visible
    expect(parsed.requestId).toBe("req-harmless-1234");
    expect(parsed.method).toBe("GET");
    expect(parsed.statusCode).toBe(200);
    expect(parsed.note).toBe("harmless diagnostic message");
    expect((parsed.user as { displayName: string }).displayName).toBe("Asha");
    expect(
      (parsed.nested as { user: { role: string } }).user.role
    ).toBe("DONOR");
  });
});

describe("Phase 4.2 — Graceful shutdown lifecycle", () => {
  it("closes HTTP server and disconnects MongoDB once even on repeated signals", async () => {
    const order: string[] = [];
    const onExit = vi.fn();
    const shutdown = createShutdownController({
      closeServer: async () => {
        order.push("server");
      },
      closeDatabase: async () => {
        order.push("db");
      },
      timeoutMs: 1000,
      onExit,
    });

    await shutdown("SIGTERM");
    await shutdown("SIGINT");

    expect(order).toEqual(["server", "db"]);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(0);
  });
});

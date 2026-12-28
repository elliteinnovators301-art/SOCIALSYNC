import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env";
import {
  assertMinorAmount,
  isNonNegativeMinorInt,
  isPositiveMinorInt,
  isValidCurrencyCode,
} from "../../src/utils/money";
import {
  computeRequirementState,
  normalizeUnit,
} from "../../src/utils/requirementMath";

describe("requirementMath helpers", () => {
  it("computes OPEN, PARTIALLY_FULFILLED, and FULFILLED using onHand + fulfilled", () => {
    expect(
      computeRequirementState({
        requiredQuantity: 100,
        onHandQuantity: 0,
        fulfilledQuantity: 0,
      })
    ).toEqual({ coveredQuantity: 0, shortageQuantity: 100, status: "OPEN" });

    expect(
      computeRequirementState({
        requiredQuantity: 100,
        onHandQuantity: 30,
        fulfilledQuantity: 25,
      })
    ).toEqual({
      coveredQuantity: 55,
      shortageQuantity: 45,
      status: "PARTIALLY_FULFILLED",
    });

    expect(
      computeRequirementState({
        requiredQuantity: 100,
        onHandQuantity: 30,
        fulfilledQuantity: 70,
      })
    ).toEqual({
      coveredQuantity: 100,
      shortageQuantity: 0,
      status: "FULFILLED",
    });
  });

  it("reopens FULFILLED when requiredQuantity increases or fulfilledQuantity decreases", () => {
    expect(
      computeRequirementState({
        requiredQuantity: 120,
        onHandQuantity: 30,
        fulfilledQuantity: 70,
        currentStatus: "FULFILLED",
      }).status
    ).toBe("PARTIALLY_FULFILLED");

    expect(
      computeRequirementState({
        requiredQuantity: 100,
        onHandQuantity: 0,
        fulfilledQuantity: 0,
        currentStatus: "FULFILLED",
      }).status
    ).toBe("OPEN");
  });

  it("preserves terminal EXPIRED / CANCELLED statuses", () => {
    expect(
      computeRequirementState({
        requiredQuantity: 100,
        onHandQuantity: 10,
        fulfilledQuantity: 0,
        currentStatus: "CANCELLED",
      }).status
    ).toBe("CANCELLED");
  });

  it("throws when onHandQuantity + fulfilledQuantity > requiredQuantity", () => {
    expect(() =>
      computeRequirementState({
        requiredQuantity: 50,
        onHandQuantity: 30,
        fulfilledQuantity: 21,
      })
    ).toThrow(RangeError);
  });

  it("normalizes units accurately", () => {
    expect(normalizeUnit("  Food   Kits ")).toBe("food kits");
  });
});

describe("money helpers", () => {
  it("accepts only safe integers for minor currency units", () => {
    expect(isPositiveMinorInt(100)).toBe(true);
    expect(isPositiveMinorInt(0)).toBe(false);
    expect(isPositiveMinorInt(10.5)).toBe(false);
    expect(isNonNegativeMinorInt(0)).toBe(true);
    expect(() => assertMinorAmount(12.34)).toThrow(RangeError);
    expect(isValidCurrencyCode("INR")).toBe(true);
    expect(isValidCurrencyCode("inr")).toBe(false);
  });
});

describe("loadEnv", () => {
  it("parses valid backend env variables matching user keys", () => {
    const cfg = loadEnv({
      NODE_ENV: "development",
      PORT: "5000",
      MONGODB_URI: "mongodb://127.0.0.1:27017/socialsync_db?replicaSet=rs0",
      JWT_SECRET: "super_secret_placeholder_123456",
      JWT_EXPIRES_IN: "15m",
      CLIENT_URL: "http://localhost:3000",
    });
    expect(cfg.PORT).toBe(5000);
    expect(cfg.CLIENT_URL).toBe("http://localhost:3000");
  });

  it("rejects invalid MONGODB_URI", () => {
    expect(() =>
      loadEnv({
        MONGODB_URI: "postgres://localhost:5432/db",
        JWT_SECRET: "super_secret_placeholder_123456",
      })
    ).toThrow(/MONGODB_URI/);
  });
});

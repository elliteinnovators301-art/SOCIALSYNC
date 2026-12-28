# SOCIALSYNC – Common API Conventions

**Document Version:** 1.0.0  
**Owner:** Member 1 – Team Lead

---

## 1. Standard Request Headers

| Header | Required | Purpose |
|---|---|---|
| `Content-Type` | On JSON bodies | `application/json` |
| `X-CSRF-Token` | On state-changing requests | Matches readable `socialsync_csrf` cookie (double-submit CSRF). |
| `Idempotency-Key` | Recommended/Required on `POST /api/v1/donations` | Prevents duplicate transaction creation (string, 8–128 chars). |
| `X-Request-Id` | Optional | Client-provided correlation ID (auto-generated if omitted). |

Authentication uses `HttpOnly` cookies (`socialsync_access`, `socialsync_refresh`) sent automatically with `credentials: 'include'`.

---

## 2. Standard Response Envelopes

### Single Resource (`200 OK` / `201 Created`)
```json
{
  "success": true,
  "message": "Resource retrieved successfully",
  "data": {},
  "meta": {
    "requestId": "req_01JEXAMPLE"
  }
}
```

### Paginated Collection (`200 OK`)
```json
{
  "success": true,
  "message": "Resources retrieved successfully",
  "data": [],
  "pagination": {
    "page": 1,
    "limit": 20,
    "totalItems": 85,
    "totalPages": 5,
    "hasNextPage": true,
    "hasPreviousPage": false
  },
  "meta": {
    "requestId": "req_01JEXAMPLE"
  }
}
```

### Error Response (`4xx` / `5xx`)
```json
{
  "success": false,
  "message": "Validation failed",
  "error": {
    "code": "VALIDATION_ERROR",
    "details": [
      { "field": "amountMinor", "message": "Must be a positive integer" }
    ]
  },
  "meta": {
    "requestId": "req_01JEXAMPLE"
  }
}
```

---

## 3. Pagination, Sorting & Filtering

| Query Param | Type | Default | Constraints |
|---|---|---|---|
| `page` | integer | `1` | `>= 1` |
| `limit` | integer | `20` | `1..100` |
| `sortBy` | string | module default (e.g., `createdAt`) | **strictly allow-listed** per endpoint |
| `sortOrder` | `asc` \| `desc` | `desc` | — |
| `search` | string | — | trimmed, max 100 chars |

---

## 4. Standard HTTP Status & Error Codes

| HTTP Status | Canonical Error Code(s) | When Used |
|---|---|---|
| `200 OK` | — | Successful GET, PUT, PATCH, DELETE |
| `201 Created` | — | Resource successfully created |
| `400 Bad Request` | `VALIDATION_ERROR`, `INVALID_ID`, `BAD_REQUEST`, `CONSENT_REQUIRED` | Invalid input schema, malformed ObjectId, missing consent |
| `401 Unauthorized` | `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `TOKEN_EXPIRED`, `INVALID_TOKEN` | Missing/expired/invalid auth cookie |
| `403 Forbidden` | `FORBIDDEN`, `ACCOUNT_SUSPENDED`, `NGO_NOT_VERIFIED`, `CSRF_INVALID` | Insufficient role, ownership violation, CSRF mismatch |
| `404 Not Found` | `NOT_FOUND` | Resource does not exist or hidden from caller |
| `409 Conflict` | `DUPLICATE_KEY`, `INVALID_STATUS_TRANSITION`, `CAPACITY_EXCEEDED`, `INSUFFICIENT_QUANTITY`, `OVER_FULFILLMENT`, `IDEMPOTENCY_CONFLICT` | Uniqueness, state machine, or atomic concurrency conflict |
| `413 Payload Too Large` | `FILE_TOO_LARGE` | Upload exceeds size limit |
| `429 Too Many Requests` | `RATE_LIMIT_EXCEEDED` | Rate limit triggered |
| `500 Internal Server Error` | `INTERNAL_SERVER_ERROR` | Unexpected server failure (stack hidden in prod) |
| `503 Service Unavailable` | `SERVICE_UNAVAILABLE` | MongoDB disconnected |

---

## 5. Date & Money Formats
- **Dates/Timestamps:** ISO 8601 UTC strings (e.g., `"2026-12-27T06:00:00.000Z"`).
- **Money:** Integer minor units (`amountMinor`, `goalAmountMinor`) + ISO 4217 uppercase 3-letter `currency` (`"INR"`, `"USD"`).

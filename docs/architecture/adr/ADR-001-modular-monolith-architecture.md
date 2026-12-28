# ADR-001: Separate Next.js & Express Modular Monolith

- **Status:** Accepted
- **Date:** 2026-12-27
- **Decision Makers:** Member 1 (Team Lead) & Team

## Context
Five developers need to build SOCIALSYNC (campaigns, sandbox donations, volunteering, reporting, Need-to-Action intelligence, moderation) in parallel using the mandated stack (Next.js, Node.js/Express.js, TypeScript, MongoDB). Using Next.js API routes for business logic would violate separation requirements; introducing microservices would add unnecessary DevOps overhead.

## Decision
1. Maintain `frontend/` (Next.js App Router) and `backend/` (Express.js REST API) as **separate applications** inside one monorepo (`SOCIALSYNC`).
2. Organize `backend/` as a **modular monolith** with strict layered boundaries (`routes -> middleware -> controllers -> services -> models`).
3. Cross-module calls occur through exported service interfaces inside the same process.

## Consequences
- **Positive:** Simple local setup, fast debugging, atomic MongoDB transactions across modules, clear folder ownership for 5 developers.
- **Negative:** Shared deployment lifecycle initially; disciplined code reviews needed to prevent tangled imports.

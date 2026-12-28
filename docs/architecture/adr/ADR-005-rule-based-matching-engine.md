# ADR-005: Explainable Rule-Based Matching Engine (No ML in v1)

- **Status:** Accepted
- **Date:** 2026-12-27
- **Decision Makers:** Member 1 & Member 5

## Context
The Need-to-Action Intelligence System matches volunteer profiles with NGO requirements/opportunities. There is no historical labeled training dataset, and introducing a Python ML microservice violates the project's mandatory technology restrictions.

## Decision
Implement a **deterministic, explainable rule-based scoring engine** inside the Express TypeScript backend (`matching.service.ts`), scoring candidates from `0–100`:
- **Skill Compatibility (0–50 pts):** `(matchedRequiredSkills / totalRequiredSkills) * 50` (with fallback bonus for preferred skills).
- **Availability Compatibility (0–25 pts):** Overlap between volunteer availability slots/days and required window.
- **Location Compatibility (0–15 pts):** Same city/area (`15`), same region/state or remote (`10`), otherwise (`0`).
- **Priority / Urgency Boost (0–10 pts):** Added weight for `high` (`5`) or `critical` (`10`) requirements.

Every match response returns the exact numeric `scoreBreakdown` and `matchedSkills[]`.

## Consequences
- **Positive:** Transparent, debuggable, testable, zero external Python/ML dependencies, zero false AI claims.
- **Negative:** Less adaptive than a trained recommender; weights may be tuned based on team testing.

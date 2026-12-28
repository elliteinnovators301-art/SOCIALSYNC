# SOCIALSYNC – Project Overview

**Full Title:** SOCIALSYNC – Intelligent NGO Resource, Campaign and Impact Management Platform  
**Tagline:** *Connecting Needs. Creating Impact.*  
**Category:** Web-Based NGO Management and Social Resource Coordination Platform  
**Document Version:** 1.0.0

---

## 1. Executive Summary

SOCIALSYNC connects **NGOs, Donors, Volunteers, and Moderators** in a single transparent platform. Beyond standard campaign publishing, volunteer scheduling, expense recording, and impact reporting, SOCIALSYNC introduces the **Need-to-Action Intelligence System**—five tightly integrated modules that match actual NGO shortages with monetary/in-kind contributions, skilled volunteers, and surplus resources shared between NGOs.

---

## 2. Problem Statement

Conventional NGO platforms suffer from four structural gaps:
1. **Fragmented Operations:** Campaigns, donations, volunteers, expenses, and impact updates live in disconnected spreadsheets or tools.
2. **Low Transparency:** Donors struggle to verify how much was received, spent, remaining, and actually delivered to beneficiaries.
3. **Need–Contribution Mismatch:** Urgent material shortages (e.g., medical kits, blankets) and surplus inventory held by neighboring NGOs go uncoordinated.
4. **Underutilized Volunteers:** Volunteer skills and availability are rarely matched systematically against actual NGO requirements.

SOCIALSYNC addresses all four gaps using standardized data models, auditable workflows, strict consent controls, and explainable rule-based matching.

---

## 3. Mandatory Technology Stack

| Layer | Technologies | Notes |
|---|---|---|
| **Frontend** | Next.js (App Router), React, TypeScript, Tailwind CSS | Independent web application (`frontend/`) |
| **Backend** | Node.js, Express.js, TypeScript, REST API (`/api/v1/`), Mongoose ODM, JWT | Independent modular monolithic API (`backend/`) |
| **Database** | MongoDB | Primary operational database (local or MongoDB Atlas) |
| **Tooling** | Git, GitHub, Postman, npm, VS Code, `.env`, Mermaid | Supporting engineering workflow |

### Architectural Restrictions (Non-Negotiable)
1. Next.js and Express.js remain **separate applications**.
2. Express.js owns all backend business logic, security enforcement, and REST APIs.
3. MongoDB is the primary database (no SQL replacement).
4. **Modular monolithic architecture** initially (no unnecessary microservices).
5. No Firebase, Supabase, or separate Python backend.
6. Major stack changes require documented ADR + team lead & team approval.

---

## 4. Core Pillars & Innovation

1. **Core Platform (Phases 1–7 & 9–10):**
   - Authentication & RBAC across 4 roles (`ngo_admin`, `donor`, `volunteer`, `moderator`).
   - Campaign lifecycle management with moderation approval gates.
   - **Sandbox Donation Simulation** (no real money transfers) with idempotency and anonymous giving.
   - Volunteer profiles, opportunities, shifts, atomic capacity enforcement, and attendance.
   - Progress updates, separate expense ledgers, consent-checked impact reports, and public transparency dashboard.
   - Moderation queue, consent history, audit logging, and security hardening.
2. **Need-to-Action Intelligence System (Phase 8):**
   - **Module A:** Need-Based Contribution Matching
   - **Module B:** Skill-Based Volunteer Matching *(explainable rule-based scoring — NOT ML/AI)*
   - **Module C:** Inter-NGO Resource Redistribution
   - **Module D:** Dynamic Shortage Detection (`shortageQuantity = requiredQuantity - fulfilledQuantity`)
   - **Module E:** Requirement Fulfillment Verification

---

## 5. Documentation Map

- Requirements: `docs/requirements/`
- Architecture & ADRs: `docs/architecture/` & `docs/architecture/adr/`
- Database Design: `docs/database/`
- API Contracts: `docs/api/`
- Application Workflows: `docs/workflows/`
- Mermaid Diagrams: `docs/diagrams/`
- Team, Git & Coding Standards: `docs/team/`

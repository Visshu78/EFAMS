# Equipment Feedback & Assessment Management System (EFAMS)

A role-based, multi-admin isolated, schema-driven defense Equipment Feedback & Assessment Management System built according to `PRD.txt` and `UI_UX.txt`.

## Architecture & Security-Extensibility Highlights

- **Strict Role-Based Access Control & Formation Isolation:** `SUPER_ADMIN` (platform-wide control & form builder), `ADMIN` (independent formation scope: equipment classifications, users, distributions, submissions), and `USER` (assigned unit-level evaluations).
- **Security-Ready Foundations:**
  - Argon2id password hashing + revocable server-side `user_sessions` + short-lived JWT access tokens with refresh token rotation.
  - Mandatory `PrincipalContext` & PostgreSQL Row-Level Security (`apply_db_security_context`) hook so future PKI/Smart-Card/MFA and database RLS drop in with zero API or business-logic refactoring.
  - Append-only `activity_logs` and immutable `feedback_submissions` sealed with canonical SHA-256 checksums.
  - Zero external CDN/font network dependencies — ready for restricted/air-gapped intranet deployments.
- **Dynamic 7-Section Form Engine & Immutable Versioning:**
  - All 7 assessment sections (Basic Details, Present Serviceability State, Comparison Matrix w.r.t. CCOR, Major Advantages, Major Disadvantages, Recommendations for Improvement, and CO/CSO 1–5 Ratings) are stored and validated dynamically from JSONB schemas.
  - Publishing creates immutable `FormTemplateVersion` snapshots (`v1`, `v2`, ...); existing distributions permanently retain their original version.
- **Unit-Level Individual Forms:** Distributing $N$ units atomically generates $N$ individual `EquipmentItems` and $N$ individual `FeedbackForms` in a single ACID transaction, supporting range & checkbox bulk assignment.

---

## Quick Start (Local Development — Works Without Docker)

### 1. Start the Backend API (Port `8000`)
```powershell
cd d:\ArmyIntership\Feedback_system\backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
- API Docs (Swagger UI): `http://localhost:8000/docs`

### 2. Start the Frontend Portal (Port `5173`)
```powershell
cd d:\ArmyIntership\Feedback_system\frontend
npm run dev
```
- Portal URL: `http://localhost:5173`

### Seeded Evaluation Accounts (when `SEED_DEMO_DATA=true`)
| Role | Username | Password | Scope |
|---|---|---|---|
| **Super Admin** | `superadmin` | `SuperAdmin@2026!` | Global Platform & Form Builder |
| **Admin A (Signals)** | `admin_signals` | `Admin@2026!` | Central Command Signals Regiment |
| **Admin B (Infantry)** | `admin_infantry` | `Admin@2026!` | Infantry Trials & Assessment Wing |
| **User (Signals)** | `user_sig1` | `User@2026!` | Assigned Signals SDR & BFSR units |
| **User (Infantry)** | `user_inf1` | `User@2026!` | Assigned Thermal Weapon Sight units |

---

## Production / Docker Compose Deployment (PostgreSQL 16 + FastAPI + Nginx)

```powershell
cd d:\ArmyIntership\Feedback_system
docker compose up --build -d
```
- Web Portal: `http://localhost:8080`
- Backend API: `http://localhost:8000`

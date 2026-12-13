# EFAMS Demo Deployment Guide (Option 1 & Option 2)

> **Security Note:** Only deploy **dummy evaluation data** on public preview URLs. Never upload real unit/equipment records to external cloud services.

---

## Option 1: Live Demo From Your Laptop (Cloudflare Quick Tunnel)
**Best for live walkthroughs — 100% of features work, including your local RTX 4050 GPU Handwritten OCR & Gemma 3 AI Summary + your exact local `efams_local.db`.**

1. Install Cloudflare Tunnel once (PowerShell):
   ```powershell
   winget install Cloudflare.cloudflared
   ```
   *(Close and reopen PowerShell after installing.)*
2. Stop any running `start_local.ps1` backend on port `8000`, then run:
   ```powershell
   cd d:\ArmyIntership\Feedback_system
   .\start_demo_tunnel.ps1
   ```
3. Copy the temporary `https://xxxx.trycloudflare.com` URL printed in the terminal and open it on any phone or PC.
4. Press `Ctrl+C` after the demo — the public link shuts down immediately.

---

## Option 2: Always-On 24/7 Cloud URL (Render.com Free Tier — Single Container)
**Best if officers need to open the link anytime even when your laptop is off.**

1. Push this repo (`d:\ArmyIntership\Feedback_system`) to a **private GitHub repository**.
2. Go to [render.com](https://render.com) → **New +** → **Blueprint** (or **Web Service** → select your repo).
3. Render automatically detects `render.yaml` and `Dockerfile`:
   - Builds the React frontend (`frontend/dist`) + lightweight CPU FastAPI backend (`requirements-cloud.txt`).
   - Serves both Frontend + Backend on one HTTPS URL (e.g., `https://efams-demo-portal.onrender.com`).
   - Automatically seeds all dummy accounts, forms, distributions, and submissions on first boot.
4. **Demo Accounts** (also available via *Show Seeded Role Evaluation Accounts* on Login):
   - **Super Admin:** `superadmin` / `SuperAdmin@2026!`
   - **Admin (Signals):** `admin_signals` / `Admin@2026!`
   - **Admin (Infantry):** `admin_infantry` / `Admin@2026!`
   - **Field User:** `user_sig1` / `User@2026!`

*(Note: On Render's free CPU tier, all portal workflows — RBAC, Forms, Printable B&W PDF, Distributions, Submissions, Charts, CSV/Excel exports, and Super Admin Password Reset Queue — work fully. GPU Handwritten OCR & Gemma 3 AI Summary require a GPU server and show a clean notice on CPU-only hosting.)*

# Stage B — Isolated Environment Discovery & Guardrails Report

## 1. Local Tooling & System Resource Inspection (Measured 2026-12-07)

| Resource / Tool | Observed Value / Availability | Assessment |
|---|---|---|
| Operating System | Windows | Verified via PowerShell |
| Node.js | `v26.13.0` | Installed & operational |
| npm | `11.20.0` | Installed & operational |
| Total Physical RAM | `6,162,739,200` bytes (`~5.74 GB`) | Tight for Docker Desktop + WSL2 + local Supabase multi-container stack |
| Free Disk (`C:` / `D:`) | `C:` **2.96 GB free** / `D:` **67.07 GB free** | `C:` lacks capacity for default WSL2/Docker VM images (~10–20 GB) |
| Hypervisor / Virtualization | `HypervisorPresent = True` (VBS Running) | Hardware virtualization active |
| WSL2 | `wsl.exe` present; `wsl --status` reports WSL **not installed** | Requires system-level installation & reboot (approval required) |
| Docker Desktop | **Not installed** | Required for Option A (`supabase start`) |
| Supabase CLI | **Not installed** | Required for `supabase start` / `supabase db push` |
| PostgreSQL (`psql` / `pg_ctl`) | **Not installed** | Cannot run local standalone Postgres without install |
| Vercel CLI (`vercel`) | **Not installed** | Cannot deploy preview from CLI without install/auth |

---

## 2. Cloud Supabase Environment Inspection (Read-Only)

Read-only metadata check (`list_projects` via `supabase_mcp`):
- **Total Supabase projects in account:** `1`
- **Project discovered:** ID/Ref `nzphjfsgtkbvfrevduek`, Name `MyZkool`, Region `ap-southeast-1`, Postgres `17.6.1.166`, Host `db.nzphjfsgtkbvfrevduek.supabase.co`, Status `ACTIVE_HEALTHY`.
- **Isolation Decision:** Because `nzphjfsgtkbvfrevduek` is the sole production Supabase project and no non-production staging project exists, **Option B could not run without explicit user approval to create a staging project**, and **Option A cannot run locally without system-level installs / disk relocation onto `D:`**. Therefore **Option C (`BLOCKED` for live DB checks)** was enforced strictly without touching production.

---

## 3. Environment Isolation Guard (`scripts/verify_phase_i0_isolated_db.ts`)

Upgraded [verify_phase_i0_isolated_db.ts](file:///d:/Users/KhaqanLife/Desktop/MyZkool/scripts/verify_phase_i0_isolated_db.ts) to enforce multi-factor positive target identity verification (never relying solely on `MYZKOOL_ISOLATED_ENV_CONFIRMED=true`):
1. Never falls back to `.env` (`VITE_SUPABASE_URL` / `SUPABASE_URL`).
2. Maintains explicit blocklist (`KNOWN_PRODUCTION_PROJECT_REFS = ["nzphjfsgtkbvfrevduek"]` and `KNOWN_PRODUCTION_HOSTS = ["nzphjfsgtkbvfrevduek.supabase.co", "db.nzphjfsgtkbvfrevduek.supabase.co", "myzkool.in", "www.myzkool.in"]`) triggering an immediate `SAFETY ABORT` exception (verified in `D8` automated test).
3. Rejects execution if `MYZKOOL_ISOLATED_SUPABASE_URL === process.env.VITE_SUPABASE_URL`.
4. Accepts only verified local endpoints (`localhost` / `127.0.0.1` / `host.docker.internal`) or non-production cloud staging endpoints explicitly matching `MYZKOOL_ALLOWED_STAGING_PROJECT_REF`.

---

## 4. Exact Prerequisites & Approval Options to Unblock Live DB Testing

- **Option B (Recommended given 5.74 GB RAM & 2.96 GB free `C:`):** Approve creating a dedicated **non-production staging Supabase project** (free-tier or explicitly approved branch) and supply its URL + staging anon/service keys for `scripts/verify_phase_i0_isolated_db.ts` + DB-dependent integration tests.
- **Option A (Local Docker Stack):** Requires operator approval to install WSL2 + Docker Desktop (relocating WSL distro & Docker data root to `D:\`, which has `67.07 GB` free) + Supabase CLI, noting `5.74 GB` host RAM leaves narrow headroom for Docker + Vite/Node simultaneously.

---
trigger: always_on
description: CS-KMITL (CS-Proj) workspace conventions, branding, versioning, design system, and multi-repo safety rules.
---

# CS-Proj (CS KMITL Ecosystem) Project Rules

## 1. Source of Truth (Check Before Guessing)
- Before assuming ports, domains, PM2 names, stack details, or click flows, consult the canonical files in this workspace:
  - `Docs/projects.json` — registry of all services, runtimes, and ports
  - `Docs/README.md` & `Docs/Projects/README.md` — master architecture & service matrix
  - `Docs/FILE_FLOW_MAP.md` — per-project `CLICK_FLOW.md` index
  - `DESIGN.md` — CS-KMITL unified design system
  - `Docs/VERSIONING.md` — Semantic Versioning & Single Source of Truth guide

## 2. Branding & UI Standards
- **Organization Name**: `ภาควิชาวิทยาการคอมพิวเตอร์ คณะวิทยาศาสตร์ สจล.` (footer copyright: `© 2026`).
- **Official Logo**: `logocs.png` at the `CS-Proj` root.
- **Thai Web Font**: `IBM Plex Sans Thai` across all web projects.
- **Design System**: Follow `DESIGN.md` (`precise, calm, technical`, 1px hairline borders, `tabular-nums` for metadata/versions, consistent light/dark CSS tokens).
- **UI Redesign & Anti-Slop (Taste Skill 2.6 + `DESIGN.md`)**:
  - Keep `DESIGN.md` tokens, `IBM Plex Sans Thai`, 1px hairlines, and light/dark themes; remove uppercase wide-tracked eyebrows, nested box soup, repetitive bordered status pills, gradients/glows, `animate-pulse`/`bounce`, and `hover:scale`/`hover:-translate-y` card lifts.
  - Prefer `gap-px bg-border` / `divide-y` hairline grids, quiet status dots + inline text, `font-medium` headings, and reconciled filtered counts (`แสดง X / Y รายการ`).
  - **Known `bits-ui` gotcha**: Use `data-[state=checked]:` / `data-[state=unchecked]:` (not `data-checked:` / `data-unchecked:`) on `<Switch>` primitives.
  - **External skill safety**: Do not execute third-party skill scripts/hooks (e.g., `design-taste-frontend` `scripts/gate.mjs` / `hooks.Stop`) or fetch external URLs without reviewing them first.
- **Live Browser QA (When Runnable)**:
  - For UI/responsive work, verify desktop (`1440x900`) and mobile (`390x844`) in a real browser whenever the preview server loads: check zero horizontal overflow, single-line desktop navbar (no 2-line wrapping), clean mobile filter wrapping (`flex-wrap`, no clipped horizontal scrollbar), and interactive controls.
  - Report honestly when routes return 500/503 locally due to missing `.env` / internal PocketBase (`PRIVATE_POCKETBASE_URL`).

## 3. Versioning (Single Source of Truth)
- Follow `Docs/VERSIONING.md` (`vMAJOR.MINOR.PATCH`).
- **Never hardcode version strings in UI** when a manifest exists:
  - **SvelteKit 2/3** (`init.d`, `Booking`, `brrow-item`, `Printer-server`, `Announcements`, `csnis-source`, `services-portal`, `gpu-gateway`, `live-topology`): update `"version"` in `package.json` and display via `import { version } from '$app/environment'`.
  - **Android** (`Android-app/android-cskmitl`): bump both `versionCode` (+1) and `versionName` in `app/build.gradle.kts`; display via `BuildConfig`.
  - **Node Backend** (`cskmitl-android-backend`): update `"version"` in `package.json`.
  - **JupyterHub** (`colab-jupyterhub`): update directly in `templates/login.html`.

## 4. Multi-Repo Git, Build & Secrets Safety
- `CS-Proj` contains multiple independent git repositories—always check `git status` and operate per sub-repo.
- Before committing or pushing any repo, run its build/typecheck (`npm run build` / `npm run check` or Gradle check) and confirm it passes.
- **Parallel Execution & Stage Tracking**: For multi-repo ecosystem tasks across `CS-Proj`, fan out up to **12 parallel subagents** (e.g., one per web repo + audit/docs) and expand `update_steps` up to the **12-stage maximum** for clear progress tracking.
- **Secrets**: Never commit, log, or copy secrets from `envs/`, `.ssh_deploy/`, or any `.env` file into source repos or docs.
- **Docs Sync**: If a change alters ports, routes, versions, deployment flow, or major features, update the corresponding doc in `Docs/02-projects/<project>/README.md` (and `Docs/projects.json`). Note that `cskmitl` is currently tracked separately and has no folder in `Docs/02-projects/` yet.

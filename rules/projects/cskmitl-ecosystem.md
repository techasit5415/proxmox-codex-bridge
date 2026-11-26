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
- **Secrets**: Never commit, log, or copy secrets from `envs/`, `.ssh_deploy/`, or any `.env` file into source repos or docs.
- **Docs Sync**: If a change alters ports, routes, deployment flow, or major features, note or update the corresponding doc in `Docs/Projects/<project>/docs/` or `Docs/HandOn/` (and `Docs/projects.json` if runtime/port changed).

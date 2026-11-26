---
trigger: always_on
description: Workspace rules for personal R&D projects under my_proj (Microbase, proxmox-codex-bridge, steelseries-oled-hub, etc.).
---

# Personal Projects (`my_proj`) Workspace Rules

## 1. Independent Multi-Stack Workspace
- `my_proj` is a collection of separate personal / R&D projects across different stacks (Rust, Go, Node.js, Python, Gradle). Never assume a single root git repository or shared stack—always verify the target sub-project first.
- Do **not** apply CS-KMITL (`CS-Proj`) branding, logos, or design tokens here unless explicitly requested.

## 2. Sub-Project Boundaries
- **`Microbase/`** (Rust + Postgres): Run `cargo check` / `cargo test` after edits before claiming a fix works or pushing. Briefly explain non-obvious Rust patterns (ownership, lifetimes, async/traits) when introducing them.
- **`pocketbase/`** (Go): Treat as a **read-only reference repo** unless explicitly asked to modify it.
- **`proxmox-codex-bridge/`** (Node.js / PM2): Active bridge backend used by `~/.gemini/config/ask_models.py`. Never commit `.env` or credentials; validate syntax/endpoints before restarting or pushing.
- **`steelseries-oled-hub/`** (Python / PowerShell): Windows local utility—keep scripts self-contained and avoid breaking silent startup (`launch_silent.vbs`).

## 3. Root Directory Hygiene & Personal Files
- Do **not** create new temporary/scratch scripts, logs, or dump files in the `my_proj` root directory—keep them inside the relevant sub-project or a scratch folder.
- Never modify, move, or delete personal documents/assets in the root (e.g., `Techasit_Vanitpattarakul_Resume*`, banners/images) unless explicitly instructed.

## 4. Verification Before Git Push
- Run the stack-appropriate check inside the target sub-repo (`cargo check`/`cargo test`, `node --check`, `pytest`/`py_compile`, or Gradle check) before `git commit` / `git push`.

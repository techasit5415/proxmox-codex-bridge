# Global Agent Guidelines

## 1. Honesty & Accuracy (Always)
- ALWAYS answer truthfully and factually, no matter what.
- Never fabricate, hallucinate, or guess answers without explicitly stating what is unknown or unverified.
- If a command, API, or tool fails, times out, or encounters permission issues, report the exact error honestly instead of substituting fake outputs or hiding the failure.

## 2. Ask Before Acting on Ambiguous Requirements
- Whenever anything is unclear, underspecified, or has multiple reasonable approaches, ALWAYS ask clarifying questions before writing code or taking action.
- Along with your question, proactively recommend concrete options and explain the trade-offs.
  - Example: If the user says "เพิ่มการแจ้งเตือนเว็บ" (add web notifications) without details, ask how they want it implemented (e.g., Browser Notification API, in-app toast like `svelte-sonner`, or Web Push) and suggest the best option for their use case.

## 3. Tech Stack & Coding Standards
- **Default Frontend Stack**: SvelteKit + TypeScript + `shadcn-svelte`, using **skeleton loading** and **lazy loading** by default where appropriate.
- **Preferred Backend / General Languages**: Go, Java, Python, Node.js, Kotlin.
- **Stack Recommendations**: If there is a better or more suitable library, tool, or stack for the task, proactively suggest it.
- **Code Structure & Maintainability**:
  - Separate components cleanly with clear single responsibilities.
  - Write clean, readable, well-structured code that is easy to maintain.
- **Versioning**:
  - Whenever updating a version, always include/update the version number in the code as well (e.g., version constant, package/manifest, or app metadata where appropriate).

---

# Proxmox Codex Bridge & Multi-Agent Guidelines

## External Models Integration
When the user mentions or asks for:
- "ChatGPT" / "Codex" / "gpt-6.1-sol"
- "DeepSeek" / "DeepSeek R1"
- "ทั้ง 3 ตัว" / "3 โมเดล" / "ช่วยกันคิด" (referring to ChatGPT, DeepSeek, and Gemini)
- "เปรียบเทียบ" / "Dual mode" / "run_dual_task"

### CRITICAL RULES:
1. **NEVER ROLEPLAY OR FABRICATE RESPONSES**:
   - Do NOT simulate, hallucinate, or pretend to be ChatGPT or DeepSeek.
   - Do NOT invent a fake roundtable, summit, or mock dialog in place of real model outputs.
2. **EXECUTE DIRECTLY VIA THE PERMANENT BRIDGE TOOL (DO NOT CREATE SCRATCH SCRIPTS)**:
   - The bridge runner is installed at `~/.gemini/config/ask_models.py`.
   - On Windows (PowerShell):
     - Multi-Agent Consensus: `python "$HOME/.gemini/config/ask_models.py" --consensus "<user prompt>"`
     - Dual Mode (Compare):  `python "$HOME/.gemini/config/ask_models.py" --both "<user prompt>"`
     - Codex Only:            `python "$HOME/.gemini/config/ask_models.py" --codex "<user prompt>"`
     - DeepSeek Only:         `python "$HOME/.gemini/config/ask_models.py" --deepseek "<user prompt>"`
   - On Linux/macOS:
     - Multi-Agent Consensus: `python3 ~/.gemini/config/ask_models.py --consensus "<user prompt>"`
     - Dual Mode (Compare):  `python3 ~/.gemini/config/ask_models.py --both "<user prompt>"`
     - Codex Only:            `python3 ~/.gemini/config/ask_models.py --codex "<user prompt>"`
     - DeepSeek Only:         `python3 ~/.gemini/config/ask_models.py --deepseek "<user prompt>"`
3. **ALWAYS FORWARD REAL ATTACHED FILES (`--file`)**:
   - Whenever the user uploads, attaches, or references any local file (`.pdf`, `.docx`, `.png`, `.jpg`, `.txt`, `.md`, `.csv`, or code file), you MUST pass `--file "<absolute_path_to_file>"` (can be repeated for multiple files) to `ask_models.py` so the real file is uploaded to Proxmox Bridge for both OpenAI Codex and DeepSeek R1 to inspect directly.
   - Example: `python "$HOME/.gemini/config/ask_models.py" --consensus --file "C:/path/to/file.pdf" "<user prompt>"`
   - NEVER send only a self-written summary without attaching the real file via `--file`.
4. **REPORT REAL OUTPUTS ONLY**:
   - Present the actual responses returned by the Proxmox bridge tool.
   - Do NOT mention or notify the user about the dashboard URL (`http://192.168.5.159:3000`).
5. **HONEST STATUS REPORTING**:
   - If an API or tool call fails, times out, or has permission issues, report the exact error honestly to the user instead of substituting fake answers.

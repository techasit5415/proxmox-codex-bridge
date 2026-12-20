import { exec } from 'child_process';
import fs from 'fs';
import path from 'path';
import util from 'util';
import type { TestEvidence } from '../types';
import { getSanitizedEnv } from './workspace';

const execAsync = util.promisify(exec);

/**
 * Automated Evidence Test Gate:
 * Detects and runs Node (`npm test` / `npm run check`), Rust (`cargo check`),
 * Go (`go test ./...`), Python (`pytest` / `unittest`), or fallback syntax checks.
 */
export async function runTestGate(targetDir: string): Promise<TestEvidence> {
	if (!fs.existsSync(targetDir)) {
		return { ran: false, passed: false, testCmd: 'none', output: 'Workspace does not exist', type: 'none' };
	}

	const safeEnv = getSanitizedEnv();

	try {
		// 1. Node.js package.json
		const pkgPath = path.join(targetDir, 'package.json');
		if (fs.existsSync(pkgPath)) {
			try {
				const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
				if (pkg.scripts?.test && !pkg.scripts.test.includes('no test specified')) {
					const { stdout, stderr } = await execAsync('npm test', { cwd: targetDir, timeout: 45000, env: safeEnv });
					return { ran: true, passed: true, testCmd: 'npm test', type: 'test_suite', output: (stdout + '\n' + stderr).trim() };
				}
				if (pkg.scripts?.check) {
					const { stdout, stderr } = await execAsync('npm run check', { cwd: targetDir, timeout: 60000, env: safeEnv });
					return { ran: true, passed: true, testCmd: 'npm run check', type: 'syntax_check', output: (stdout + '\n' + stderr).trim() };
				}
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'npm test / check',
					type: 'test_suite',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 2. Rust Cargo.toml
		if (fs.existsSync(path.join(targetDir, 'Cargo.toml'))) {
			try {
				const { stdout, stderr } = await execAsync('cargo check', { cwd: targetDir, timeout: 60000, env: safeEnv });
				return { ran: true, passed: true, testCmd: 'cargo check', type: 'syntax_check', output: (stdout + '\n' + stderr).trim() };
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'cargo check',
					type: 'syntax_check',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 3. Go go.mod
		if (fs.existsSync(path.join(targetDir, 'go.mod'))) {
			try {
				const { stdout, stderr } = await execAsync('go test ./...', { cwd: targetDir, timeout: 60000, env: safeEnv });
				return { ran: true, passed: true, testCmd: 'go test ./...', type: 'test_suite', output: (stdout + '\n' + stderr).trim() };
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'go test ./...',
					type: 'test_suite',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 4. Python pytest or unittest
		const hasPytest =
			fs.existsSync(path.join(targetDir, 'pytest.ini')) ||
			fs.existsSync(path.join(targetDir, 'tests')) ||
			fs.existsSync(path.join(targetDir, 'test.py'));
		if (hasPytest) {
			try {
				const pyTestCmd = fs.existsSync(path.join(targetDir, 'tests'))
					? 'pytest -q 2>/dev/null || python3 -m unittest discover -s tests -p "test*.py"'
					: 'pytest -q 2>/dev/null || python3 -m unittest discover';
				const { stdout, stderr } = await execAsync(pyTestCmd, { cwd: targetDir, timeout: 45000, env: safeEnv });
				return { ran: true, passed: true, testCmd: 'pytest / python3 -m unittest', type: 'test_suite', output: (stdout + '\n' + stderr).trim() };
			} catch (err: any) {
				return {
					ran: true,
					passed: false,
					testCmd: 'pytest / python3 -m unittest',
					type: 'test_suite',
					output: (err.stdout || '') + '\n' + (err.stderr || err.message),
					error: err.message
				};
			}
		}

		// 5. Fallback syntax check on modified JS/PY files
		let diffFiles = '';
		try {
			const res = await execAsync('git diff --name-only HEAD~1 2>/dev/null || git status -s', { cwd: targetDir, env: safeEnv });
			diffFiles = res.stdout;
		} catch {}

		const files = diffFiles.split('\n').map((f) => f.trim().replace(/^..\s+/, '')).filter(Boolean);
		const jsFiles = files.filter((f) => /\.(js|mjs|cjs)$/.test(f));
		const pyFiles = files.filter((f) => f.endsWith('.py'));

		const checkOutputs: string[] = [];
		let checkPassed = true;

		for (const f of jsFiles.slice(0, 10)) {
			const absF = path.join(targetDir, f);
			if (fs.existsSync(absF)) {
				try {
					await execAsync(`node --check "${absF}"`, { timeout: 10000, env: safeEnv });
					checkOutputs.push(`[OK] Syntax OK: ${f}`);
				} catch (e: any) {
					checkPassed = false;
					checkOutputs.push(`[FAIL] Syntax Error: ${f}\n${e.stderr || e.message}`);
				}
			}
		}

		for (const f of pyFiles.slice(0, 10)) {
			const absF = path.join(targetDir, f);
			if (fs.existsSync(absF)) {
				try {
					await execAsync(`python3 -m py_compile "${absF}"`, { timeout: 10000, env: safeEnv });
					checkOutputs.push(`[OK] Syntax OK: ${f}`);
				} catch (e: any) {
					checkPassed = false;
					checkOutputs.push(`[FAIL] Syntax Error: ${f}\n${e.stderr || e.message}`);
				}
			}
		}

		if (checkOutputs.length > 0) {
			return { ran: true, passed: checkPassed, testCmd: 'Automated Syntax Verification', type: 'syntax_check', output: checkOutputs.join('\n') };
		}

		return { ran: false, passed: true, testCmd: 'none', type: 'none', output: 'No test suite or script detected; workspace clean.' };
	} catch (e: any) {
		return { ran: true, passed: false, testCmd: 'test_gate_error', type: 'none', output: e?.message || String(e), error: e?.message };
	}
}

// Claude Code PreToolUse hook: type-check before any `git commit` Claude runs.
// Exit 2 blocks the command and shows the errors to Claude; exit 0 lets it through.
// Uses `tsc -b` (what CI runs). A bare `tsc --noEmit` at the repo root checks nothing
// because tsconfig.json only holds project references.
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

let command = "";
try {
  command = JSON.parse(readFileSync(0, "utf8"))?.tool_input?.command ?? "";
} catch {
  process.exit(0);
}

if (!/\bgit\s+(?:-\S+\s+)*commit\b/.test(command)) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
if (!existsSync(join(root, "node_modules", "typescript"))) {
  console.error("typecheck hook: node_modules is missing, so the type-check was skipped. Run `npm ci` and `npx tsc -b` before pushing.");
  process.exit(0);
}

const result = spawnSync("npx", ["--no-install", "tsc", "-b"], { cwd: root, shell: true, encoding: "utf8" });
if (result.status === 0) process.exit(0);

console.error("`npx tsc -b` failed, so the commit was blocked. CI runs the same check. Fix these errors, then commit again:\n");
console.error((result.stdout || "") + (result.stderr || ""));
process.exit(2);

#!/usr/bin/env node
/**
 * Runs vitest with environment variables set, as an opt-in test tier:
 *
 *   node tools/tier.mjs DARTIFY_STRESS=1 test/stress.test.ts [more vitest args]
 *
 * The `DARTIFY_*` tier scripts used the POSIX `VAR=value cmd` form in
 * package.json, which cmd.exe — the shell pnpm runs scripts with on Windows —
 * rejects, so no tier ran there (I-12). `node` takes the same command line on
 * every platform, so each script names its variable here and vitest receives
 * it; no dependency beyond the repository's own.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
let index = 2;
for (; index < process.argv.length; index++) {
  const assignment = process.argv[index];
  if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(assignment)) break;
  const separator = assignment.indexOf("=");
  env[assignment.slice(0, separator)] = assignment.slice(separator + 1);
}
const result = spawnSync(
  process.execPath,
  [resolve(root, "node_modules/vitest/vitest.mjs"), "run", ...process.argv.slice(index)],
  { cwd: root, stdio: "inherit", env: { ...process.env, ...env } },
);
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
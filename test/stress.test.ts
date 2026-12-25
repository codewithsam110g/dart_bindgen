/**
 * Tier 3 — stress. Opt-in:
 *
 *   DARTIFY_STRESS=1 pnpm test:run test/stress.test.ts
 *
 * Runs the current `def_files/` corpus — every file, in both output targets
 * (`package:js` and `dart:js_interop`, D-43) — and asserts on the *output*,
 * not just the absence of an exception (`X-12`): no file may throw, return a
 * non-TypeScript generation/emission error, or contain an
 * `// ERROR emitting` marker. Deliberately snapshot-free: byte-exact output over a corpus this
 * size is unreviewable (X-02), but "the tool survived every file in
 * DefinitelyTyped" is a real and cheap signal, and it is the thing most likely
 * to catch a parser change that throws on some construct nobody thought about.
 *
 * Skipped by default so the normal suite stays fast.
 */

import { Transpiler } from "../src/transpiler";
import { expect, test, describe } from "vitest";
import { readFileSync } from "fs";
import { join, basename } from "path";
import fg from "fast-glob";

const ENABLED = process.env.DARTIFY_STRESS === "1";

const defFilesDir = join(process.cwd(), "def_files");
const defFiles = ENABLED
  ? fg.sync("**/*.d.ts", { cwd: defFilesDir }).sort()
  : [];

/** Both output targets, checked in turn; the tier names each one rather than
 * inheriting the default, so a change of default cannot silently retarget it. */
const TARGETS = ["package:js", "js_interop"] as const;

async function runCorpus(target: (typeof TARGETS)[number]): Promise<void> {
  const failures: { file: string; error: string }[] = [];
  const emptyOutputs: string[] = [];
  const returnedErrors: { file: string; error: string }[] = [];
  const errorMarkers: string[] = [];
  const backendNotes = new Map<string, number>();
  const started = Date.now();

  for (const relPath of defFiles) {
    const source = readFileSync(join(defFilesDir, relPath), "utf-8");

    try {
      const result = await Transpiler.transpileFromString(source, {
        fileName: basename(relPath),
        debug: false,
        target,
      });

      // An empty render for a non-trivial input means every declaration was
      // dropped — not a crash, but worth surfacing.
      if (result.content.trim() === "" && source.trim() !== "") {
        emptyOutputs.push(relPath);
      }
      // TypeScript's own diagnostics (`TS####`) describe the input, not
      // dartify; everything else is a pipeline failure, except the notes the
      // backend deliberately leaves beside its output (`I-02`: they reach
      // `errors` now): a declaration it left out or bound differently, with
      // the reason. Those are counted by code below, never silently. An
      // `EMIT_ERROR` is a failure, whatever else is a note.
      const notes = new Set(
        result.diagnostics.filter((d) => d.phase === "emit" && d.code !== "EMIT_ERROR").map((d) => `${d.code}\u0000${d.message}`),
      );
      for (const error of result.errors) {
        if (notes.has(`${error.code}\u0000${error.message}`)) {
          backendNotes.set(error.code, (backendNotes.get(error.code) ?? 0) + 1);
        } else if (!/^TS\d+$/.test(error.code)) {
          returnedErrors.push({ file: relPath, error: `${error.code}: ${error.message}` });
        }
      }
      if (result.content.includes("// ERROR emitting")) errorMarkers.push(relPath);
    } catch (error) {
      failures.push({
        file: relPath,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  if (failures.length > 0) {
    console.error(`\n❌ [${target}] ${failures.length} file(s) threw:`);
    for (const { file, error } of failures.slice(0, 25)) {
      console.error(`  ${file}: ${error}`);
    }
    if (failures.length > 25) {
      console.error(`  … and ${failures.length - 25} more`);
    }
  }

  if (emptyOutputs.length > 0) {
    console.warn(
      `\n⚠️  [${target}] ${emptyOutputs.length}/${defFiles.length} file(s) rendered empty`,
    );
  }

  console.info(
    `[${target}] ${defFiles.length} file(s) in ${((Date.now() - started) / 1000).toFixed(1)}s; ` +
      `backend notes by code: ${JSON.stringify(Object.fromEntries([...backendNotes].sort()))}`,
  );
  expect(failures).toEqual([]);
  expect(returnedErrors).toEqual([]);
  expect(errorMarkers).toEqual([]);
}

describe.skipIf(!ENABLED)("stress: full def_files corpus", () => {
  for (const target of TARGETS) {
    test(`every file transpiles without throwing (${target})`, async () => {
      await runCorpus(target);
    }, 900_000);
  }
});

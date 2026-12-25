# WFX brief: the gate passes on Windows

**Status:** Done (2026-12-20, merged into `dev`)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode), testing on the Windows build machine.
**Branch:** a worktree the planner creates from `dev` after this brief's commit.
**Decisions:** D-14, D-28, D-40, D-51, HD-04, HD-15. Read each entry in `docs/decisions-log.md` or
`docs/hardening/decisions-log.md`.
**Read first:** `docs/process.md` (Verification and its Windows note), `docs/decisions.md`, this brief, the log entries
above, the I-12 to I-15 rows in `docs/issues.md`, the WIN brief's planner rulings (`docs/milestones/WIN.md`), and in
`docs/architecture.md` the `src/reporting/` row (`path.ts` is the CLI's native-path display).
Code: `package.json` (scripts), `test/**`, `tools/realPackages.ts`, `test/dart/dart-gate.test.ts`,
`test/api/browser.test.ts`, `test/api/parity.test.ts`, `src/cli*.ts`, `src/reporting/`.

## Outcome

On a Windows machine with a default Git install, `pnpm install` and the full gate, parity, the browser run and the
stress tier pass with the documented commands, and the CLI prints each path one way. Generated output already equals
macOS byte for byte (WIN); this brief makes the tests and the instruments say so.

## Items

| ID | Item |
|----|------|
| WFX-1 | **The test suite runs on Windows (I-12).** A `.gitattributes` that checks text out with LF (`* text=auto eol=lf`, plus binary rules if any), and tests that do not depend on the checkout's line endings where that is cheap; the `DARTIFY_*` scripts work under pnpm's Windows shell without a new dependency (for example a small Node launcher or vitest configuration); `dart` is found when it is a Flutter `.bat` shim (spawn through a shell on win32, or resolve the executable); `findChrome()` knows the Windows install paths; tests build path keys and expectations through the core path rules (`toCorePath`, `/` separators) instead of native `join`/`resolve`. Enumerate every failing test from the WIN run (logs on the Windows build machine, the scratch folder's `logs` on the Windows build machine) and say which change fixed each. |
| WFX-2 | **One spelling per path in CLI output (I-13).** The CLI prints native paths (`src/reporting/path.ts`); find every CLI line that prints a core (`/`) path instead, such as the log callback's `[TS1110] C:/…` against the summary's `C:\…`, and make them all native. Library API results keep core paths. Parity against `1.1.1` on Windows: compare CLI text with separators normalised on win32 only, and say so in the test. |
| WFX-3 | **Analyzer output read correctly on Windows (I-14).** `dart analyze --format=machine` escapes backslashes in file fields; `test/dart/dart-gate.test.ts` (census sets) and `tools/realPackages.ts` (which drops every diagnostic on Windows today) must parse them on both platforms. Show the Windows `real-packages` run reporting the same analyzer figures as macOS. |
| WFX-4 | **The Windows analyzer crash (I-15).** Reduce the hostile-text `dart:js_interop` package to a minimal reproduction of `Null check operator used on a null value` in `LibraryReader._readDirectiveUri`; find whether our output or test layout triggers it (a URI, a path, a file name) or whether it is a Dart SDK bug. If ours, fix it. If the SDK's, write the upstream issue text into the report (do not file it) and make the test record it as a known crash on Windows, named, never silently skipped. |
| WFX-5 | **Verify on the Windows build machine.** Copy the finished tree (without `node_modules`) to a fresh scratch folder on the Windows build machine with `scp`, using a default-Git CRLF checkout of `dev` overlaid by your changes, or `git bundle` plus clone, so the CRLF case is really tested. Run `pnpm install --frozen-lockfile`, the full gate, parity, browser and stress with the commands `docs/process.md` documents, and `pnpm real-packages` on the existing install in the scratch folder's `real` on the Windows build machine. Also rerun the full gate on this Mac. |
| WFX-6 | **Docs.** `docs/process.md`'s Windows note covers every tier (or says none needs a special form now); the I-12 to I-15 rows in `docs/issues.md`. Propose changelog lines; don't edit `CHANGELOG.md`. |

## Allowed dependencies

None. Anything else is a proposal.

## Non-goals (binding)

- Any change to generated output on either platform.
- Library API path spelling (stays core paths).
- Filing an upstream issue; GUI or system-level changes on the Windows build machine.
- No git operations that change state in this repository; no pushes from either machine.

## Acceptance

1. On the Windows build machine, from a default-Git checkout: the full gate, `test:parity`, `test:browser` and `test:stress` pass (or
   I-15 is a named, recorded known crash with an upstream issue text), with the documented commands.
2. On this Mac: the full gate, `test:parity`, `test:browser` and `test:stress` pass; generated output unchanged.
3. Every WIN failure is mapped to the change that fixed it.

## Planner rulings

**2026-12-20, review of the report (Qwen4).** Accepted. On the Windows build machine, from a default Git checkout: the
full gate, parity (85/85), the browser tier (Chrome found without an override) and stress pass with the documented
commands; the real-package run counts the same 21 warnings and 273 infos as macOS; on macOS the gate and parity are
unchanged and generated output is untouched (only `src/cli.ts` and `src/reporting/path.ts` changed in `src/`, and the
new line conversion is a no-op off Windows). Every WIN failure is mapped to its fix. Choices accepted: resolving
`dart.exe` behind the `.bat` shim rather than spawning a shell; a dependency-free `tools/tier.mjs` launcher; I-15
recorded as a named known crash on Windows in the `dart:js_interop` gate only. I-15 is a Dart SDK bug (the analysis
driver cache under `%LOCALAPPDATA%` is outside the gates' fresh-HOME isolation on Windows); the upstream issue text is in
the report and is filed only with the owner's approval. Planner fix at the merge: the WIN and WFX briefs, the BND briefs,
the roadmap and the I-12 row named local paths and build hosts, which a public repository must not; they now say "the
Windows build machine" and "a local clone". Left for later: recording the same known crash in the `package:js`
gate's negative test, and a cross-platform `clean` script.

## History

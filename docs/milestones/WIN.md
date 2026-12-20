# WIN brief: the gate on Windows before `2.0.0`

**Status:** Done (2026-12-20)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode), working on the Windows build machine over
SSH.
**Branch:** none. This is a verification run: it changes no file in the repository.
**Decisions:** D-14, D-16, D-28, D-40, D-51, HD-04, HD-15. Read each entry in `docs/decisions-log.md` or
`docs/hardening/decisions-log.md`.
**Read first:** `docs/process.md` (Verification, including the note on running the stress tier on Windows),
`docs/decisions.md`, this brief, `CLAUDE.md` ("Commands").

## Outcome

The `2.0.0` candidate on `dev` is known to pass, or known to fail with registered issues, on Windows: the full gate,
parity, the browser run where Chrome exists, the stress tier, and the D-51 symlink behaviour.

## Items

| ID | Item |
|----|------|
| WIN-1 | **Set up in the home folder only.** On the Windows build machine (PowerShell over SSH), clone the public repository `https://github.com/codewithsam110g/dart_bindgen` into a fresh folder under the home folder and check out `dev` at the commit the planner names. Node 24 and Dart 3.13.5 are installed; the `pnpm` shim is broken: repair it inside the home folder (for example `corepack` or a user-level install of the version `package.json` pins), never system-wide. If something needs administrator rights, stop and report it. |
| WIN-2 | **Run.** `pnpm install --frozen-lockfile`, then the full gate from `docs/process.md`, `pnpm test:parity`, `pnpm test:browser` (it may skip if Chrome is absent: say so), `pnpm test:stress` (see `process.md` for the Windows form of its environment variable), and `pnpm real-packages` on a fresh npm install of the 26 packages at the versions in `docs/v2-real-packages.md`, both targets. Also run the D-51 tests (`test/api/symlinks.test.ts`, `test/api/identities.test.ts`, the symlinked watch tests): say whether they ran or skipped, and why. Developer mode is on, so symlinks should be creatable. |
| WIN-3 | **Compare.** For the real packages and the gate corpora, compare the generated files with the same run on macOS, regenerated on this Mac from the same commit into `/tmp/win-mac-*`. Report every difference, path separators and line endings included. |
| WIN-4 | **Report failures as findings.** For each failure: the command, the error, a minimal reproduction and the root cause where you can find it, as a proposed issue. Do not change the repository to make anything pass. |

## Allowed dependencies

pnpm, user-level on the Windows build machine. Nothing else.

## Non-goals (binding)

- Fixing anything: fixes go into their own briefs.
- Any GUI, screen capture or system-level change on the Windows build machine.
- No git operations on this Mac's repository; no pushes from the Windows build machine.

## Acceptance

1. Every command in WIN-2 has a recorded result (pass, fail with output, or skip with the reason).
2. WIN-3's comparison is in the report.
3. Every failure is a proposed issue with a reproduction.

## Planner rulings

**2026-12-20, review of the report (Qwen4).** Accepted. Generated output on Windows equals macOS byte for byte (4,867
real-package files and 12 gate-corpus runs, no CR bytes, no separator differences); 26 of 26 compile in both targets;
the D-51 symlink tests ran and passed (developer mode is on). Failures are registered: I-12 (the suite on Windows: CRLF
checkout, `DARTIFY_*` env syntax, the `dart.bat` shim, `findChrome()`, native path keys in tests), I-13 (CLI path
spelling), I-14 (analyzer output parsing), I-15 (an analyzer crash on Windows). All four go to brief WFX. The two
environment repairs (pnpm and `dart.exe` on the session path, both under a scratch folder on the Windows build machine) are accepted;
the Windows build machine keeps that folder for WFX.

## History

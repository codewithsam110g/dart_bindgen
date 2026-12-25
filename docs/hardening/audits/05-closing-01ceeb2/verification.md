# Planner's verification of the closing audit (`CL5`), 2026-12-25

**Method.** Every finding was checked against the source at `01ceeb2` (HEAD, nothing changed since). Every reproduction was
generated in both outputs; TypeScript 5.8.3 (`--strict`) judged which inputs are valid; Dart 3.13.5 analyzed the CL5-002,
003 and 006 output; the published 1.1.1 was run on CL5-001, 002, 004, 007 and two variations; `-w` was run live through a
symlinked and a real folder. Variations `v1`–`v6` are the planner's own.

**Not redone.** The 16 rows the audit calls Fixed: they rest on the planner's own checks at each merge and the audit's.
The Linux half of CL5-005 is read from the code (`linkPaths()` returns no link for a relative import), not run. CL5-009 was
read, not run on Windows.

| Finding | Verdict | Severity (audit → verified) | Evidence and qualification |
|---|---|---|---|
| CL5-001 | Agree with qualification | medium → medium | Reproduced. **Wider than stated:** not only literal keys. `export * from "./b"` (with `g_1`) and `export { f as g } from "./a"` hides `b`'s `g_1` in both outputs, as 1.1.1 already did (`v2`). The literal-key form is new in 2.0.0 (HG-9). |
| CL5-002 | Agree | medium → medium | Reproduced in both outputs; `num v = fn_1` fails with `INVALID_ASSIGNMENT`. 1.1.1 was wrong too, in another way (`fn_2` bound to the first overload). |
| CL5-003 | Agree with qualification | medium → low | Reproduced, two analyzer errors. It needs a TypeScript member literally named `JS$toString`, next to a `toString()` from another supertype. |
| CL5-004 | Agree with qualification | medium → low | Reproduced. Part 1 (`T[]` and `ReadonlyArray<T>`) is input TypeScript refuses (TS2717), so only a diagnostic is lost. Part 2 is valid input and splits, as in 1.1.1; it needs both halves to declare the same optional property in different spellings. |
| CL5-005 | Agree with qualification | medium → medium | Live: 0 rebuilds through `/tmp`, 1 through `/private/tmp`. **Also not covered by VFY-004:** on Linux with Node 22 a linked folder imported by a relative path is not watched, whatever the root. |
| CL5-006 | Agree with qualification | low → low | Reproduced; with `implements I` put back the output analyzes clean. The input is invalid TypeScript (TS2416, TS2420). The repeated diagnostic is real. |
| CL5-007 | Agree | low → low | Reproduced in both outputs; the same in 1.1.1. |
| CL5-008 | Agree with qualification | low → low | The name `JS$_pub_1` is D-62's rule for a renamed export, not a defect. The missing `hide` is, and is **wider than stated**: any function whose overloads are keyed in one file (`on_click`) and numbered in the other (`on_1`) leaves the other file's names exported (`v1`). |
| CL5-009 | Agree | low → low | Follows from the expression; log text on Windows only. |
| CL5-010 | Agree | low → low | Every cited line checked. The `CLAUDE.md` line is changed when the gate closes, as intended. |

**Counts:** 10 findings, all real: 4 agreed, 6 with qualification. As verified: 0 high, 3 medium, 7 low. No new VFY finding.

**Reach.** None occurs in the 26 real packages: no exported name was lost on them, and their output compiles in both targets.

**Proposal.** Fix all ten in one brief, `HG-12`, before 2.0.0. CL5-001, 002, 007 and 008 are one subject (which names a barrel
exports) and freeze with 2.0.0; CL5-005 breaks D-16; the rest are small and local.

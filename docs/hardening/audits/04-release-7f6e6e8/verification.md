# Verification of audit 04 (planner intake, 2026-12-25)

**Audited commit:** `7f6e6e8`. **Checked at:** `dev` `a93f405`; `src/` is identical, so every finding still applies.

**Method.** All 14 CLI reproductions run in both outputs on this code and on the published 1.1.1, then `dart analyze`; the
three API reproductions run; the code behind findings 1 to 5, 7, 8, 9, 13, 14, 18, 19 and 22 read; `pnpm audit` run; the 26
real packages regenerated in both outputs and searched for the defects' shapes.

**Limits.** RC2-001's runtime crash was not rerun (its binding was read in the output). RC2-008 and RC2-009 could not be
compared with 1.1.1 (my script failed there). The Windows cases (RC2-013c, RC2-019 part 4) were checked on macOS only.
The code behind RC2-006, 010, 011, 012, 015 and 016 was checked by output, not line by line. The `audit-verify` session
stopped on a provider quota before writing anything.

**Counts:** 24 real: 14 Agree, 10 Agree with qualification, 0 Disagree. No finding was refuted.

**Real packages:** 26 of 26 compile in both outputs with 0 analyzer errors. Of 3,100 names in `show` lists none is missing,
and there is no `DECLARATION_MERGE_CONFLICT`. `UnrepresentableNull` appears 8 times (RC2-017). So the compile failures
below are not hit by the 26; other libraries can hit them.

| ID | Audit | Verdict | My severity | New since 1.1.1? | What it does |
|---|---|---|---|---|---|
| RC2-001 | critical | Agree with qualification: only with the new `--root-is-default` | high | yes | compiles, then calls the wrong object (`MyLib.MyLib`) |
| RC2-002 | high | Agree | high | yes | a barrel exports `on_1, on_2`, which no longer exist: users of the barrel cannot compile |
| RC2-003 | high | Agree with qualification: 1.1.1 wrote no barrel at all, so the fix is incomplete, not a regression | medium | no, incomplete fix | drops overloads and the type half of a default export |
| RC2-004 | high | Agree with qualification: 1.1.1 gives the same output | medium | no, incomplete fix | explicitly exported overloads and `_names` are hidden |
| RC2-005 | high | Agree with qualification: needs a method named after its class plus the literal | low | yes | does not compile |
| RC2-006 | high | Agree with qualification: 1.1.1 has 1 of the 2 conflicts | medium | partly | does not compile |
| RC2-007 | high | Agree | high | no, incomplete fix | `public` on a class member is ordinary TypeScript and still splits a type in two; reported by a diagnostic |
| RC2-008 | high | Agree with qualification: watch mode, when a linked package is removed | medium | not compared | a stale library stays |
| RC2-009 | high | Agree | high | yes, by reasoning (the type was never inferred before) | watch mode keeps an old type after an edit in the same file |
| RC2-010 | high | Agree with qualification: 1.1.1 gives the same 3 errors | medium | no | `package:js` does not compile |
| RC2-011 | high | Agree with qualification: 1.1.1 gives the same 2 errors | medium | no | `package:js` does not compile |
| RC2-012 | high | Agree with qualification: 1.1.1 is worse | medium | no | `package:js` does not compile; one shadowed member is silent |
| RC2-013 | high | Agree with qualification: the paths come from the caller; `generate()` produced only the Windows cross-drive case | medium | yes (new API) | a library user who writes untrusted paths can write outside the folder |
| RC2-014 | medium | Agree | medium | not compared | breaks D-20; no wrong output shown |
| RC2-015 | medium | Agree | low | no | needs input TypeScript itself rejects |
| RC2-016 | medium | Agree | low | yes | the widening is reported for the declaring file, not for the renamed re-export; the output has the comment |
| RC2-017 | medium | Agree | medium | yes | inferred `null`, `bigint` and optional flags get a placeholder type |
| RC2-018 | medium | Agree | medium | yes | overloads keep numbers where D-57 promises names; fixing it after 2.0.0 would rename public members |
| RC2-019 | medium | Agree: parts 1 to 3 reproduced, part 4 read in the code | low | not compared | rare path shapes |
| RC2-020 | medium | Agree: one of the three was already fixed today (`a93f405`) | medium | yes | the README contradicts 2.0.0 |
| RC2-021 | medium | Agree. A fresh `npm install` already gets the patched version, because the range allows it | low | n/a | lockfile and dev tools |
| RC2-022 | low | Agree | low | n/a | a test that skips two import forms |
| RC2-023 | low | Agree | low | n/a | outdated secondary docs |
| RC2-024 | low | Agree | low | n/a | two unused functions |

No new defect (`VFY`) was found while verifying.

**Proposed fix set:** all 24 before release. The high ones are few, but names and exports freeze at 2.0.0: fixing RC2-001 to
006, 007, 017 and 018 later would change what users import and call.

**Proposed split**

| Brief | Findings | Area |
|---|---|---|
| HG-9 | RC2-001 to 007, 018 | names, exports and merging, both outputs |
| HG-10 | RC2-010, 011, 012, 014, 015, 016 | the `package:js` backend |
| HG-11 | RC2-008, 009, 013, 017, 019 to 024 | watch mode, API paths, inferred types, dependencies, docs, tests |

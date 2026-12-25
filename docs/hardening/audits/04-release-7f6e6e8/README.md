# Audit 04: release audit of the `2.0.0` candidate at `7f6e6e8`

- **Audited commit:** `7f6e6e8` (`dev`), everything since the published `1.1.1`.
- **Date:** 2026-12-25.
- **Auditor:** an independent outside session (Gemini 4 Neon) using the `audit` skill, with no part in the work.

## Files imported

| File | Origin in `/audit/04-release-7f6e6e8/` |
|---|---|
| [`summary.md`](summary.md) | Written at intake |
| [`verification.md`](verification.md) | The planner's verdict on every finding |
| [`review/00-request.md`](review/00-request.md) | `00_REQUEST.md` |
| [`review/01-plan.md`](review/01-plan.md) | `01_PLAN.md` |
| [`review/02-inventory.md`](review/02-inventory.md) to [`review/06-security.md`](review/06-security.md) | `02_INVENTORY.md`, `03_IVI.md`, `04_IMPLEMENTATION.md`, `05_DEPLOYMENT.md`, `06_SECURITY.md` |
| [`review/master.md`](review/master.md), [`review/findings.md`](review/findings.md), [`review/findings.json`](review/findings.json) | Same names |
| [`review/audit-summary.md`](review/audit-summary.md) | `summary.md`, renamed because `summary.md` here is the intake's |

All names are lowercase with `-` for `_`.

## Left out and sanitized

- The reproductions (`repro/`) stay in the git-ignored `/audit/`. The HG briefs turn them into fixtures and tests.
- Local folder prefixes were removed, so paths are relative to the repository. The folder of the 26 pinned packages and the
  skill folder are written as placeholders. The names of build hosts were removed from
  the security report. Nothing else in the text was changed.

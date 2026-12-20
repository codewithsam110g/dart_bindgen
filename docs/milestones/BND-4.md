# BND-4 brief: hls.js, konva and jQuery, and a rebuild on the 2.0.0 candidate

**Status:** Done (2026-12-20, bindings repository, one fix round)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode).
**Branch:** none in this repository. The work happens in a local clone of the bindings repository
(`dart_bindgen-bindings`, public, `main` at `ae84f03`); the planner commits and pushes.
**Decisions:** D-47, D-52, D-54, D-55, D-56, **D-57**, **D-58**, **D-59**, **D-60**. Read each entry in
`docs/decisions-log.md`.
**Read first:** in this repository: `docs/process.md`, `docs/decisions.md`, this brief, the log entries above, the
planner rulings of `docs/milestones/BND-2.md`, `BND-3.md` and `EXP.md`, the I-16 to I-21 rows in `docs/issues.md`. In
the bindings repository: `README.md`, `CONTRIBUTING.md`, `docs/design.md`, `src/` and the existing configs.

## Outcome

The bindings repository offers hls.js, konva and jQuery, which the generator could not bind correctly before EXP, and
every library is rebuilt with the current `2.0.0` candidate (`dev`), so the archives reflect D-57 to D-60.

## Items

| ID | Item |
|----|------|
| BND4-1 | **The generator's new option in configs.** A config can pass `--root-is-default` (D-58); the build records it like the other flags, and it is part of the reproducible inputs. Tests for accept and for an unknown flag. |
| BND4-2 | **Three libraries.** hls.js (with `--root-is-default`), konva (with `--root-is-default`; check the entry and the default against konva's browser build) and `@types/jquery` with the `jquery` runtime build of a matching release line. Each meets the full bar with a runtime test that calls the main class or function. A library that still cannot meet it is reported with evidence. |
| BND4-3 | **chart.js's entry.** Its runtime test imports the entry library now that it exports `Chart` (D-59), instead of `types/index.dart`. |
| BND4-4 | **Rebuild everything on the candidate.** Build every library with a local generator build of the generator repository's `dev` (`pnpm build` and `npm pack` in the generator's local checkout; tarball under `/tmp/bnd4-*`). Every library still passes every check and rebuilds byte-identically; list which archives changed against BND-3's hashes and why (D-57 names, D-60's merged pixi.js and three.js types, D-59's routing). Runtime tests that called a numbered overload now renamed by D-57 are updated. |
| BND4-5 | **Docs.** `README.md` library list and `docs/design.md`; CONTRIBUTING for the new flag. Propose generator-repository changes; don't edit it. |

## Non-goals (binding)

- maplibre-gl (the owner ruled it stays out), highlight.js, lodash (L2), ol's nested defaults (I-21).
- Releases, the workflow, pushing; the generator repository is read-only except `pnpm build` and `npm pack`.
- No git operations that change state in either repository.

## Acceptance

1. `pnpm typecheck`, `pnpm test`, `pnpm test:toolchain`, `pnpm test:pipeline` and `pnpm validate` pass.
2. A table of all offered libraries with both builds' SHA-256, which changed since BND-3 and why, and the three new
   libraries' runtime results.

## Planner rulings

**2026-12-20, review of the report (Qwen4).** Accepted: hls.js and konva (with `--root-is-default`) and jQuery meet the
bar with runtime tests against their real builds; chart.js's runtime test imports the entry; every library rebuilt
byte-identically on the candidate, 12 unchanged and 7 changed for the reasons D-57 to D-60 give. Deviations accepted:
the Apache-2.0 signature accepts the licence's own short-form notice (hls.js), the README line for the flag. Fix round 1
(planner ruling): no revision bumps before the first release, so every package starts at revision 0 (CONTRIBUTING now
says so), and the repository README's opening says it is public and unreleased. The repository offers 22 libraries.

## History

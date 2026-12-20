# BND-3 brief: the build tool opens eight more libraries

**Status:** Done (2026-12-20, bindings repository `ae84f03`)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode).
**Branch:** none in this repository. The work happens in a local clone of the bindings repository
(`dart_bindgen-bindings`) (public, `main` at `c2fb61d`); the planner commits and pushes.
**Decisions:** **D-47**, D-52, D-54, **D-55**, **D-56**. Read each entry in `docs/decisions-log.md`.
**Read first:** in this repository: `docs/process.md`, `docs/decisions.md`, this brief, the log entries above,
`docs/milestones/BND-1.md` and `docs/milestones/BND-2.md` with their planner rulings, `docs/v2-real-packages.md`. In
the bindings repository: `README.md`, `CONTRIBUTING.md`, `docs/design.md`, `src/` (especially `license.ts`, `config.ts`,
`runtime.ts`), and the existing configs.

## Outcome

The bindings repository offers eight more of the 26 libraries, each meeting the full bar: socket.io-client, ol,
three, maplibre-gl, pdfjs-dist, highlight.js, @codemirror/view and monaco-editor. BND-2 left them out only because of
three limits of the build tool, which this brief removes without weakening any check.

## Items

| ID | Item |
|----|------|
| BND3-1 | **Licence check.** The MIT signature accepts the standard text in either quote style (`"AS IS"` and `'AS IS'`), with a test for each, and still rejects a text that is not MIT. Check the other licences' signatures for the same kind of brittleness. |
| BND3-2 | **Exact prerelease versions.** A config may pin an exact prerelease (`3.1.0-beta.0`) for a library or a linked package; it is still one exact version with its integrity hash, never a range. Tests for accept and reject. |
| BND3-3 | **Runtime page for module and AMD builds.** The runtime test can load a library's ES module build or AMD build as well as a classic script, and waits for asynchronous results before taking the snapshot (with a timeout that fails the test, never a skip). Everything stays self-contained in the page as today (no network, inline or local files only), and the oracle and expected-output rules are unchanged. Each new loading path has a test that fails on a broken input. Write the design into `docs/design.md`. |
| BND3-4 | **The eight libraries.** Configs, pinned typings and linked packages (D-54), and a runtime test each, following `CONTRIBUTING.md` (update it for the new loading paths). Every one builds, passes every check and rebuilds byte-identically with a local generator build (`pnpm build` and `npm pack` in the generator's local checkout on `dev`; tarball under `/tmp/bnd3-*`). Avoid numbered overload calls where another call works (D-57 renames literal-distinguished ones in `dart:js_interop` output). A library that still cannot meet the bar is reported with its reason and evidence. |
| BND3-5 | **Docs.** The repository's `README.md` library list and `docs/design.md`. Propose changes for the generator repository; don't edit it. |

## Allowed dependencies

None new without a reason in the report (prefer Node built-ins).

## Non-goals (binding)

- hls.js, chart.js's entry, konva and jQuery: brief EXP fixes the generator for them first.
- Weakening any check of D-47 or D-56, or changing the archive format (D-55).
- Releases, the workflow, pushing, the site, the generator repository (read-only except `pnpm build` and `npm pack`).
- No git operations that change state in either repository.

## Acceptance

1. `pnpm typecheck`, `pnpm test`, `pnpm test:toolchain`, `pnpm test:pipeline` and `pnpm validate` pass in the bindings
   repository.
2. Each new tool path (BND3-1 to BND3-3) has a test shown failing on a broken input.
3. A table of the eight libraries (version, licence, linked packages, archive size, SHA-256 of both builds, runtime
   result) and every library that still cannot meet the bar, with its reason.

## Planner rulings

**2026-12-20, review of the report (Qwen4).** Accepted: six libraries added (socket.io-client, ol, three.js, pdfjs-dist,
@codemirror/view, monaco-editor), each built twice byte-identically with a runtime test against the real module or AMD
build; the repository offers 19. The three tool changes each have tests shown failing on the old code. Deviations
accepted: ol generated from `index.d.ts` (its other entries bind `ol.default`, now I-21); monaco's `--js-root monaco`
for `dart:js_interop` output too; the same-release-line check applied to the library's own runtime build only; build
metadata refused in exact versions. The owner ruled (2026-12-20): maplibre-gl stays out while its
`@maplibre/maplibre-gl-style-spec` declares ISC and ships BSD-3-Clause text, since D-47's check promises that the
declared and shipped licences agree. highlight.js stays out until a CommonJS loading path is wanted (no browser build in
its npm package). Committed and pushed by the planner.

## History

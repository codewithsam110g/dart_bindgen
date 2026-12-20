# BND-2 brief: the other 23 libraries

**Status:** Done (2026-12-20, bindings repository `c2fb61d`)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode).
**Branch:** none in this repository. The work happens in the bindings repository at
`/Users/ssrk/Projects/dart_bindgen-bindings` (public on GitHub, `main` at `bc43ec0`); the planner commits and pushes.
**Decisions:** D-45, **D-47**, D-52, **D-54**, **D-55**, **D-56**. Read each entry in `docs/decisions-log.md`
(`### D-NN`).
**Read first:** in this repository: `docs/process.md`, `docs/decisions.md`, this brief, the log entries above,
`docs/milestones/BND-1.md` (with its planner rulings), `docs/v2-real-packages.md` (the 26 libraries, their versions,
entries and `--js-root`). In the bindings repository: `README.md`, `CONTRIBUTING.md`, `docs/design.md`, the three
existing configs under `libraries/`, and `src/`.

## Outcome

The bindings repository has a config, pinned typings and a runtime test for each of the other 23 libraries of
`docs/v2-real-packages.md`, and every one that can meet D-47's bar builds, passes every check and rebuilds
byte-identically with the local generator build. A library that cannot meet the bar is reported with the reason, not
forced through.

## Items

| ID | Item |
|----|------|
| BND2-1 | **Configs.** For each library: the npm package and exact version from `docs/v2-real-packages.md` (the typings package where the library has no types of its own, as `@types/three` for three), npm's integrity hash, the licence (D-47's allow-list; a library outside it is reported), the entries and `--js-root` that `tools/realPackages.ts` uses, every linked typings package pinned (D-54), and the index entry with D-56's naming rule. Follow `CONTRIBUTING.md` exactly; if it is wrong or missing a step, fix it and say so. |
| BND2-2 | **Runtime tests.** Each library gets the smallest runtime test that proves the bindings drive the real library in Chrome: a Dart program, a JavaScript oracle doing the same thing, and the committed expected output. Exercise something that would break if the bindings were wrong (a class constructed and a method called, a callback, a returned value checked), not only an import. Avoid calling numbered overload names (`m_1`, `m_2`) where another call does the job: brief OVL is about to rename `dart:js_interop` overloads after their string literal (`on_14` becomes `on_collisionStart`); list every numbered call you had to keep. |
| BND2-3 | **Build and check.** Build every library with the local generator: run `pnpm build` and `npm pack` in `/Users/ssrk/Projects/dartify` (its `dev` branch; writes only its git-ignored `dist/` and a tarball under `/tmp/bnd2-*`), then the repository's own `--dev-generator` flow. Every library passes every check and rebuilds byte-identically; report the archive SHA-256 of both builds. A library that fails a check because of a generator defect is reported as a proposed issue with a minimal reproduction; one that fails because of its typings (as matter-js's `Runner.run(engine)`) is reported with the evidence. Sizes: report each archive's size; flag any above 5 MB. |
| BND2-4 | **Docs.** The repository's `README.md` lists the libraries it offers; `docs/design.md` gains anything the 23 taught you. Propose changelog and docs changes for the generator repository; don't edit them. |

## Allowed dependencies

None new in the bindings repository without a reason in the report.

## Non-goals (binding)

- Changing the build tool's checks or the archive format (D-55, D-56); propose instead.
- Releases, the workflow, pushing (the planner does those), the site, the generator repository (read-only except
  `pnpm build` and `npm pack`).
- No git operations that change state in either repository.

## Acceptance

1. Every library that meets the bar builds and rebuilds byte-identically, with its runtime test passing; `pnpm test`,
   `pnpm test:toolchain`, `pnpm test:pipeline` and `pnpm validate` pass in the bindings repository.
2. Every library that does not is listed with its reason and evidence.
3. The list of numbered overload calls kept in runtime tests is in the report.

## Planner rulings

**2026-12-20, review of the report (Qwen4).** Accepted: 10 libraries meet the bar (marked, dayjs, cesium, phaser, howler,
d3, chart.js, rxjs, tone, pixi.js), each built twice byte-identically with a passing runtime test; 13 are reported with
evidence, as the brief allowed. The runtime tests found four generator defects `dart analyze` and dart2js miss, now
I-16 to I-19 (brief EXP); lodash's empty bindings are milestone L2. The three build-tool limits (licence quote style,
exact prerelease versions, module and AMD builds in the runtime page) go to BND-3. CONTRIBUTING fixes and the three
unit-test updates accepted. Committed and pushed by the planner.

## History

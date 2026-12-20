# BND-1 brief: the bindings pipeline, end to end, for three libraries

**Status:** Done (2026-12-20, committed locally in `dart_bindgen-bindings` as `ec13eb3`; no remote yet, D-52)
**Implementer:** a fresh `implementer` (Sonnet 5.5, its agent default): the brief turns a security bar into a design.
**Branch:** none in this repository. The work happens in a new local repository at
`/Users/ssrk/Projects/dart_bindgen-bindings` (the planner creates it empty, on branch `main`; D-52: local first).
**Decisions:** **D-47**, **D-52**, D-40, D-43, D-45, D-46, D-51, D-14. Read each entry in `docs/decisions-log.md`
(`### D-NN`).
**Read first:** `docs/process.md`, `docs/decisions.md`, this brief, the log entries above, `README.md` ("Use as a
library", the CLI usage), `docs/v2-real-packages.md` ("Reproducing"), `test/e2e/` (how the gate runs generated
bindings against real libraries).
Code: this repository is read-only, except `pnpm build` and `npm pack` to make the local generator build.

## Outcome

A local repository that turns a small per-library config into a `dart pub` package nobody has to trust blindly: built
only from recorded inputs, byte-for-byte reproducible, with an allow-listed archive and a published SHA-256, checked
with `dart analyze`, dart2js, dart2wasm and a runtime test, and installable with `dart pub add` from a static package
repository. Three libraries go through it: `h3-js`, `@types/leaflet` and `@types/matter-js`. The CI workflow that will
build, attest and release them is written, ready for when the owner creates the GitHub repository.

## Items

| ID | Item |
|----|------|
| BND1-1 | **Config and index.** One config per library (D-47): npm package and exact version, the typings entry, npm's integrity hash, the licence, the `dart_bindgen` version and flags (`--js-root` where needed), and the runtime test. The index maps each npm package to its `bindgen_<library>` name (D-47's naming rule) and the build refuses a duplicate. Choose the format and justify it. |
| BND1-2 | **Build.** From a config: fetch the npm tarball, verify it against the recorded integrity hash, extract only what generation needs, run the pinned `dart_bindgen` (dev mode: the local build from `npm pack` of this repository, which marks the result not publishable, D-52), and write the Dart package: `pubspec.yaml` (name, version per D-47: the library's major and minor, our revision as the patch), `lib/`, the typings' `LICENSE`, `README.md` (what it binds, how it was built, how to verify it), `CHANGELOG.md`. Linked dependency libraries (D-45: `@types/leaflet` pulls in `geojson`) need a policy: bundle them in the package, or depend on another `bindgen_` package. Choose, justify it, and write it as a proposed decision. |
| BND1-3 | **The bar (D-47), enforced by the build.** The archive holds only `lib/**/*.dart`, `pubspec.yaml`, `LICENSE`, `README.md` and `CHANGELOG.md`, nothing else (no `hook/`, no `bin/`); the typings' licence is MIT, BSD, Apache-2.0 or ISC; building twice from the same inputs gives a byte-identical archive (a deterministic tar and gzip: sorted entries, fixed times and owners, no gzip timestamp); `dart analyze` is clean, dart2js and dart2wasm compile a program that imports every library, and the runtime test passes against the real library (reuse the approach of `test/e2e/`). Each check fails the build on its own and has a test that shows it failing. |
| BND1-4 | **The package repository.** Generate the static `dart pub` API files (`api/packages/<name>` with `versions`, `archive_url`, `archive_sha256`, `pubspec`). Serve the index and the archives from two different local static servers (a different host or port for archives, as GitHub Releases will be, D-52) and show, with real commands and output: `dart pub add 'bindgen_h3_js:{"hosted":"<index url>"}'` installs and `dart pub get` verifies the hash; a tampered archive fails with a hash error; the lock file records the SHA-256. |
| BND1-5 | **CI, written, not run.** A GitHub Actions workflow for the future repository: build and check every changed config, rebuild to prove reproducibility, attest each archive (`actions/attest-build-provenance`), upload it as a release asset that is never replaced, publish the updated index for the site, and refuse a not-publishable build. Pin every action by commit SHA. Say what can only be tested once the repository exists. |
| BND1-6 | **Docs in the new repository.** `README.md` (what this is, how to install a package, how to verify one: the SHA-256 and `gh attestation verify`), `CONTRIBUTING.md` (adding a library by pull request), and a short design note covering every choice above. Use the `write-like-me` skill for both. Propose changelog lines and docs changes for this repository; don't edit them. |

## Allowed dependencies

In the new repository: whatever the build needs, each one justified in the report (prefer Node built-ins and a small,
well-known tar library over many dependencies). Nothing new in this repository.

## Non-goals (binding)

- The other 23 libraries (later briefs, possibly on Qwen4), the site's bindings pages, live demos.
- Creating the GitHub repository, pushing anything, running CI, creating releases or attestations (D-52: the owner
  creates the repository when this works).
- Changing the generator: a generator defect found here is reported with a reproduction, as a proposed issue.
- No git operations that change state in either repository; the planner commits.

## Acceptance

1. The three libraries build, pass every BND1-3 check, and rebuild byte-identically (show the hashes of both builds).
2. Each BND1-3 check has a test shown failing on a deliberately broken input.
3. BND1-4's install, verify, tamper and lock-file steps are shown with real command output, with the archives served
   from a different host or port than the index.
4. The workflow file exists with every action pinned by SHA, and the report lists what it could not test.

## Planner rulings

**2026-12-20, review of the report (Sonnet 5.5).** Accepted. Planner checks: the new repository's files scanned (no
home paths; the only matches are the public site domain), 64 files committed locally on `main`. The implementer's
evidence: the three archives rebuild byte-identically (SHA-256 per library in the report); every BND1-3 check is shown
failing on a broken input; `dart pub add` installs from an index on one host and archives on another (D-52's open
question, plus a 302 to a third host), the hash matches in the archive, the index and `pubspec.lock`; a tampered archive
is refused. Proposals taken as decisions: bundled linked typings (D-54), the archive format with a pinned pure-JavaScript
deflate because `node:zlib` bytes depend on the machine (D-55), and D-47's wording made exact (D-56: names, NOTICE,
analyzer strictness, the runtime host, and what a hash does and does not protect). Deviations accepted, including the
CLI commands added for the workflow. Left for later: a licence for the repository and its creation on GitHub (the
owner's), the first CI run (cross-runner reproducibility, real release redirects, attestations), the remaining 23
libraries (BND-2), and the generator wishes (a `--json` diagnostics output, a package-mapping option for linked typings,
a `-dev` version suffix for local builds).

## History

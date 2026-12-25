# Decisions (full log)

Every decision ever made here, in order, with its reasons: accepted, superseded, deferred and pending alike. This file
is **append-only**. The only edit to an existing entry is its **Status** line, when a later decision supersedes or
refines it, or when a pending or observed one is settled.

What is in force now is listed in [decisions.md](decisions.md). Nobody needs to read this file through: open the
entries a brief cites, by ID (`### D-NN`). Hardening decisions (`HD-NN`) have their own log,
[hardening/decisions-log.md](hardening/decisions-log.md).

**Entry format**

```
### D-NN: short title
- **Status:** Accepted | Superseded by D-NN | Refined by D-NN | Deferred | Pending | Observed
- **Scope:** global | area: <name>
- **Date:** YYYY-MM-DD
- **Decision:** what was decided, as precisely as it needs to be.
- **Why:** the reasons, and the alternatives turned down.
- **Supersedes:** D-NN — what changed and why the old decision no longer holds.   (only when it replaces one)
- **Ref:** a doc, an ADR, a brief item.                                           (optional)
```

A superseding entry carries enough of the old decision's story that a reader understands the change without opening
the old entry; the old entry stays for the rest.

**History of this file.** D-01–D-32 were moved here unchanged from the one-table `decisions.md` at the D3 2.0.0 upgrade
(2026-11-23). In that format the reasons were written into the decision itself, so those entries have no separate
**Why** line. D-05–D-18 were the project's documented choices in `PLAN.md` / `CLAUDE.md` before D3 adoption; D-19–D-29
were recorded from the code as Observed and confirmed by the user at adoption (2026-11-05). Long-form reasoning for
D-05–D-15 is in [history/plan-s0-s6.md](history/plan-s0-s6.md).

---

### D-01: Project name
- **Status:** Superseded by D-38
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** Project name **dartify**, published to npm as **`dart_bindgen`**. Public GitHub repository `codewithsam110g/dartify`. Solo-developer project.
- **Ref:** `package.json`

### D-02: Licence
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** License: **Apache-2.0**.
- **Ref:** `LICENSE`

### D-03: Process
- **Status:** Refined by D-33
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** Process: **D3** (docs-driven development) with a planner/implementer loop, per `docs/process.md`.
- **Ref:** [process.md](process.md)

### D-04: Commits and attribution
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **No commits by implementation agents.** The planner commits verified checkpoints after review. **No AI attribution** in commits, PRs, code or docs.
- **Ref:** [process.md](process.md)

### D-05: v1 is a js_facade_gen drop-in targeting package:js
- **Status:** Superseded by D-43
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **v1 is a drop-in replacement for the archived `dart-lang/js_facade_gen`, targeting `package:js`.** Deliberate: existing users' `package:js` / `dart:html` dependencies extend past the generated bindings, so swapping the tool is near-zero friction where a migration is a project. v1 also emits the `dart:html` / `dart:typed_data` substitution imports js_facade_gen produced. Do not propose migrating the primary backend to `dart:js_interop`. The README states the `package:js` target explicitly.
- **Ref:** [history/plan-s0-s6.md](history/plan-s0-s6.md) "Product direction"

### D-06: v2 adds a dart:js_interop backend behind a flag
- **Status:** Refined by D-34
- **Scope:** area: v2
- **Date:** 2026-11-05
- **Decision:** **v2 adds a `dart:js_interop` backend behind a CLI flag** — a second `Backend` (`src/engine/emitter/backend.ts`) consuming the same owned `LinkedProgram`, not a second compiler. Platform types map to `package:web` instead of `dart:html`.
- **Ref:** [roadmap.md](roadmap.md)

### D-07: Versioning: the next published version is 1.0.0
- **Status:** Refined by D-36
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Versioning: the next published version is `1.0.0`.** No 0.6/0.7/0.8/0.9 (that ladder was drawn against the deleted 5-pass architecture and is void); no intermediate point releases. Optional `1.0.0-beta.n` under the npm `next` tag before the `latest` promotion. After v1: `2.0.0` (D-06). `0.5.0` stays on `main` until v1 replaces it wholesale.
- **Ref:** [history/plan-s0-s6.md](history/plan-s0-s6.md) "Release policy"

### D-08: The input contract is declaration files
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **The input contract is declaration files**, not arbitrary executable `.ts`: ambient/exported declarations, declaration merging, module/global augmentation and type syntax. No function-body, statement, implementation-inference or general expression lowering.

### D-09: Never degrade silently
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Never degrade silently.** Every unrepresentable construct survives into the output with its origin visible, and unsupported cases get a diagnostic.
- **Ref:** design principle 1

### D-10: Degrade to a named type, never bare dynamic
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Degrade to a *named* type, never bare `dynamic`** (`E-16`): mint a documented `typedef KeyOfBoxString = dynamic;` stated once, and use the name at every use site.
- **Ref:** design principle 2

### D-11: The IR is the contract
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **The IR is the contract**: anything not captured at parse time is unrecoverable. IR nodes retain the source `name`; output identity lives in `dartName` / `jsName` and reference `resolvedDartName`. Never recover a JS spelling by splitting a Dart identifier.
- **Ref:** design principle 3

### D-12: The linker owns cross-declaration semantics
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **The linker owns cross-declaration semantics** (overloads, augmentation, renaming, imports). Linking returns an owned `LinkedProgram` that backends consume explicitly.
- **Ref:** design principle 4

### D-13: Instruments are not pipeline stages
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Instruments are not pipeline stages.** The dependency graph, IR dumps and diagnostics consume phase output and live outside the shipped entry graph (`tools/graph.ts`, `tools/ir.ts`). When the graph was imported from `linkerPhase`, `@viz-js/viz` was 95% of the bundle (finding `D-07`).
- **Ref:** design principle 5

### D-14: dart analyze is the acceptance test; analyzer-clean is not "works"
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **`dart analyze` is the v1 acceptance test**, gated by an exact categorized census (`test/dart/baseline.json`): a new category, changed count or missing one fails. Analyzer-clean is **not** "works": dispatch and local type capture are proven by the dart2js runtime probe (`def_files/synthetic/runtime/`) and the e2e suite against the real npm packages.
- **Ref:** [history/plan-s0-s6.md](history/plan-s0-s6.md) "The v1 acceptance test"

### D-15: h3 is the real consumer and gate
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **h3 is the real consumer and gate.** The author maintains uber/h3's Dart bindings, generated by js_facade_gen; `def_files/h3/h3.d.ts` is the motivating input and `h3_web.golden.dart` (63/63 declarations reproduced) is a floor that must not break — never evidence that anything else works (h3 has no `extends`, `implements`, generics, interfaces or cross-file imports).
- **Ref:** [architecture.md](architecture.md) "Purpose"

### D-16: Watch output equals a cold build
- **Status:** Refined by D-64
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Watch mode output equals a cold build, byte for byte.** When unsure, invalidate more. Every new invalidation shortcut needs a differential edit in `test/watch-differential.test.ts`; heritage and structural-shape changes re-render everything.

### D-17: Finding IDs are stable
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Finding IDs are stable**: never renumbered or deleted (renumbering was considered at adoption and rejected: hundreds of commit messages, the CHANGELOG, tests and both release audits cite them, and history can't be rewritten); resolved ones are marked `[FIXED]`. Commit messages and PR text cite them. Pre-D3 finding prefixes (`R P T I L E D X W CA DAR`) coexist with D3's `D-NN` / `I-NN` as described under Rules above.
- **Ref:** [hardening/stage-register/README.md](hardening/stage-register/README.md)

### D-18: Branches
- **Status:** Superseded by D-37
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Branches:** `refactor/orchestration` is the working branch (broken states between briefs are fine); `main` is what ships to npm and is touched only at a release.
- **Ref:** [process.md](process.md)

### D-19: Three-phase pipeline
- **Status:** Refined by D-40
- **Scope:** area: pipeline
- **Date:** 2026-11-05
- **Decision:** **Three-phase pipeline**: symbol generation (`phase/symbolGeneration.ts` → `parser/*` → IR → `SymbolTable`) → semantic + linker (`semantic/*`, `linkerPhase.ts`) → emission (`phase/emitterPhase.ts` → `Backend`). `Transpiler` seams: `analyze()`, `analyzeProgram()`, `render()`, `transpile()`, static `transpileFromString()`.
- **Ref:** `src/transpiler.ts`

### D-20: Run-owned compiler state
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Run-owned compiler state** (task 4.11): each `Transpiler` call owns its project, resolution accumulators, symbol table, namespace aliases and diagnostics. No singleton, broad mutable `CompilationContext` or serialization lock; phases get narrow dependencies; generation diagnostics are returned, never logged through global state. The immutable parser `ParseContext` is unrelated and stays.
- **Ref:** [milestones/S4-pre-s5-barrier.md](milestones/S4-pre-s5-barrier.md)

### D-21: FQN scheme
- **Status:** Accepted
- **Scope:** area: symbols
- **Date:** 2026-11-05
- **Decision:** **FQN scheme**: `<abs file path>::<scope|segments|>Name`; `::` splits physical from logical, `|` splits scope segments; anonymous hoisted types are `<file>::Anon_<sanitised scope>`, marked explicitly (provenance is never inferred from the `Anon_` prefix).
- **Ref:** `src/symbol/fqn.ts`

### D-22: Platform types come from browserTypes.ts
- **Status:** Refined by HD-10
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** (a committed validator). **Platform types** come from `src/engine/emitter/packagejs/browserTypes.ts`, a port of js_facade_gen's `lib/dart_libraries_for_browser_types.ts` validated against Dart SDK 3.13 (500 of 633 entries kept). It is generated: regenerate and re-validate, never hand-edit. Entries match checker-confirmed `IRType.host` identity (`I-15`), never a leaf spelling. `Partial`/`Required`/`Readonly`/`NonNullable` lower to their argument; every other unmapped host type is a named `dynamic` typedef (`E-36`).
- **Ref:** `browserTypes.ts`

### D-23: Never emit the shapes that crash the Dart 3.13 analyzer
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-11-05
- **Decision:** **Never emit the two shapes that crash the Dart 3.13 analyzer** (`E-37`): a type-parameter bound naming a `dynamic` typedef, and a `dynamic` typedef instantiated with a generic function's own type parameter. Bounds are emitted only when class-like; dynamic-like aliases drop their arguments.

### D-24: Overrides must be provable
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-11-05
- **Decision:** **Overrides must be provable against every overridden declaration**, not only the nearest (TypeScript checks structurally, Dart nominally): `provableSubtype`, the inherited-member chain, `covariant` and parameter padding.
- **Ref:** `src/engine/emitter/packagejs/`

### D-25: Computed and symbol keys
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-11-05
- **Decision:** **Computed / symbol keys** are retained in the IR and emitted as an explicit unsupported diagnostic; a symbol expression is never stringified.

### D-26: Emission errors are contained and visible
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-11-05
- **Decision:** **Emission errors are contained and visible**: each declaration is wrapped in a `try/catch` that produces a `// ERROR emitting …` marker plus an `EMIT_ERROR` diagnostic. The stress tier asserts on output (no markers, no returned errors), not merely on the absence of an exception; new tiers do the same.
- **Ref:** `test/stress.test.ts`

### D-27: Reference ledgers change only deliberately
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Reference ledgers change only deliberately.** `test/conformance/ledger.json` fails both when a parity case regresses and when a non-parity case starts matching (promote it with the reason removed); `test/dart/baseline.json` is exact.
- **Ref:** `test/conformance/`

### D-28: Toolchain
- **Status:** Refined by D-32
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** (Node floor). **Toolchain**: pnpm (`packageManager` pinned, `pnpm-lock.yaml`); Node `^20.19.0 \|\| ^22.12.0 \|\| >=23` (floor set by `yargs@18`); ESM bundle via tsup; `ts-morph` ≥ 28 (tuple `OptionalTypeNode`, `T-10`). Generated `*.dart` is git-ignored; hand-written Dart under `def_files/**` and `test/**` is allow-listed (`X-16`).
- **Ref:** `package.json`, `.gitignore`

### D-29: The legacy implementation is an exhibit
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **`docs/history/legacy/`** is the author's original 3-day implementation, kept as an architectural exhibit: not built, not type-checked, not to be "cleaned up".
- **Ref:** [history/README.md](history/README.md)

### D-30: Hardening before release and v2
- **Status:** Refined by D-36
- **Scope:** area: release
- **Date:** 2026-11-05
- **Decision:** **Hardening before release and v2.** Every verified finding of the v1 release audits (the 48 of the combined master report) and the open pre-D3 findings go through the hardening gate ([hardening/](hardening/README.md)) before the `1.0.0` publish; v2 starts after the publish. A finding that turns out impractical to fix is closed only by an explicit HD decision (Won't fix / known issue), never by omission.
- **Ref:** [roadmap.md](roadmap.md)

### D-31: js_facade_gen parity is a floor, not the goal
- **Status:** Refined by D-44
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Refines D-05: js_facade_gen parity is a floor, not the goal.** dartify's aim is type safety and a better developer experience instead of `dynamic` everywhere. Output matches js_facade_gen where that serves users and may be better where it can (named types, correct dispatch, typed interop). Every departure is deliberate: recorded in `test/conformance/ledger.json` (D-27) or, for a design-level one, in an HD. Command-line parity is best effort (HD-07).
- **Supersedes:** D-05 (refines it; the reason is in the Decision line above)
- **Ref:** [hardening/decisions.md](hardening/decisions.md) HD-02, HD-07

### D-32: Node 22.12 is the floor
- **Status:** Accepted
- **Scope:** area: toolchain
- **Date:** 2026-11-05
- **Decision:** **Refines D-28: Node 22.12 is the floor; Node 20 is dropped.** `engines.node` becomes `^22.12.0 \|\| >=24`; the CI Node matrix is 22.12.0, 24.x and 26.x (the floor of each supported line plus the current one); the bundle targets `node22`. Node 20 reached end-of-life on 2026-04-30, and the test runner chosen in HG-1 (vitest 5) supports only `^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0`. Breaking for anyone running dartify on Node 20 — `0.5.0` declared no `engines` — so the `1.0.0` CHANGELOG states it.
- **Supersedes:** D-28 (refines it; the reason is in the Decision line above)
- **Ref:** [hardening/milestones/HG-1.md](hardening/milestones/HG-1.md)

### D-33: Who implements is chosen per piece of work
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-23
- **Decision:** **Refines D-03: who implements a piece of work is chosen per piece of work.** Process: D3, per `docs/process.md`. The planner does small work itself (a few files, no new design, reviewable in one sitting) and hands brief-sized work to an implementer agent; either way the work follows the same docs-first rules, gate and merge.
- **Supersedes:** D-03 (refines it; the reason is in the Decision line above)
- **Ref:** [process.md](process.md)

### D-34: The `dart:js_interop` backend
- **Status:** Refined by D-35, HD-30
- **Scope:** area: v2
- **Date:** 2026-12-13
- **Decision:** **Refines D-06.** The `dart:js_interop` backend is `src/engine/emitter/jsinterop/`, a second `Backend` over the same `LinkedProgram`, selected by `--target js_interop` (`TranspilerOptions.target`, `WatchSessionOptions.target`, `transpileFromString`'s `target`); `--target package:js` is the default and its output stays byte-identical to v1, which the whole v1 gate enforces on the v2 branch. The backend follows the Dart interop documentation (https://dart.dev/interop/js-interop): every class and interface is an `extension type X._(JSObject _$X) implements JSObject` (each type its own representation name, so two same-library supertypes never both declare `_`); members are `external` with `@JS('key')` where the Dart name differs; an interface is an object-literal factory with named parameters for the keys that are Dart names; platform types are `package:web` extension types (the generated `WEB_TYPES` registry, checked against package:web in the Dart gate); arrays, promises and functions are `JSArray<T>`, `JSPromise<T>` and `JSFunction`; unions, `unknown` and `any` are `JSAny?`; symbol index keys are `JSSymbol`; generic parameters are bounded by `JSAny?` and type arguments are JavaScript types; `Date` is the same `JSDate` (with `toDateTime` / `fromDateTime`) as an extension type; keys and paths `@JS` cannot spell (`.`, `,`, empty) bind through `dart:js_interop_unsafe`; a call signature is a `call` method through `Reflect.apply`; a member named like an `Object` member binds as `JS$name` (matching HD-28); leading-underscore top-level exports (`_helper`) are renamed to `$helper` (suffixed on collision) with `@JS('_helper')` so other Dart libraries can call them, and `{@inheritDoc}` tags are stripped from JSDoc comments; a static that clashes with an inherited instance member is a top-level `Owner_name` binding; heritage on a JavaScript type with no extension type to implement is dropped with `HERITAGE_DROPPED`.
- **Why:** `dart analyze` does not check `dart:js_interop`'s static rules and `dart compile js` / `dart compile wasm` do (no Dart function types, `Object?`, `dynamic` or named parameters in externals; extension-type member conflicts; getter/setter subtyping), so each rule above is checked under Dart 3.13 in the gate (both JS and Wasm). The names PHASE2 allocates (HD-28) are kept, so both targets bind the same keys and the runtime probes of the package:js gate run unchanged against the js_interop output (10 programs, the same expected output except where a list arrives as a `List<String>`). Alternatives turned down: a separate IR walk (D-06: one compiler); `@staticInterop` classes (deprecated in favour of extension types); mapping arrays to `List` (needs a copy at every call; `toDart` is explicit); typed Dart callback wrappers (much heavier output).
- **Ref:** `test/dart/jsinterop-gate.test.ts`, `test/jsinterop-backend.test.ts`

### D-35: js_interop output on real packages
- **Status:** Refined by D-50
- **Scope:** area: v2
- **Date:** 2026-12-13
- **Decision:** **Refines D-34 after generating 26 real npm packages ([v2-real-packages.md](v2-real-packages.md)).** In js_interop output: every type parameter is bounded by `JSAny?`, its TypeScript bound in a comment; a supertype is left out, with a comment and a diagnostic, when it would make the type implement itself (`HERITAGE_CYCLE`, seen through `Partial`, `Required`, `Readonly` and structural conformances), implement one generic type with two sets of type arguments (`HERITAGE_GENERIC_CONFLICT`, the first kept), or repeat a `package:web` type a project supertype already implements (`HERITAGE_OVERLAP`); a read-only member whose supertypes have setters of other types, or setters from two declarations, also declares a setter of the getter's type, and a redeclared getter restates its own setter; import prefixes avoid every identifier the library's code uses and Dart's built-in identifiers; only Dart primitives (`JSString`, `JSNumber`, `JSBoolean` and typedefs of them) are converted with `.toDart` / `.toJS` in call signatures. package:js output is unchanged (and v1 `package:js` output on those packages is left untouched for parity).
- **Why:** each was a dart2js or analyzer error on a real package (bounds: TypeScript checks structurally, Dart nominally; heritage and setters: extension types cannot implement themselves or two instantiations of one type, and inherited setters must agree and take the getter's type; prefixes: a local name shadows a prefix and `static` cannot be one; conversion: `.toDart` exists on primitives only). Before, 14 of 26 packages compiled; after, all 26 compile with no analyzer errors. Alternatives turned down: failing generation on these shapes (every large package would fail); keeping named bounds.
- **Ref:** [v2-real-packages.md](v2-real-packages.md), `tools/realPackages.ts`, `def_files/synthetic/jsinterop/realworld/`, `test/jsinterop-backend.test.ts`

### D-36: Release order and 1.1.0 versioning for `--target js_interop`
- **Status:** Accepted
- **Scope:** area: release
- **Date:** 2026-12-13
- **Decision:** **Refines D-07 and D-30.** `1.0.0` ships the hardened `package:js` generator on `main` first. The `dart:js_interop` backend (`--target js_interop`) was developed on the `v2` branch before publishing `1.0.0` and ships immediately after `1.0.0` as **`1.1.0`** (strictly additive: default target stays `package:js` and `package:js` output is byte-identical across 2,060 files).
- **Supersedes:** D-07, D-30 (refines them; the reason is in the Decision line above)
- **Ref:** D-06, D-07, D-30, D-34

### D-37: Branches: `dev` for work, `main` for releases only
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-19
- **Decision:** **`dev` is the working branch**: each brief branches from it and merges back, it is pushed after every merge, and broken states between briefs are fine. **`main` holds only released code**: it moves only when the user merges a release pull request from `dev`, and that commit is the one tagged and published (`docs/procedures/release.md`). Nothing is committed to `main` directly, docs included. A fix that cannot wait for unreleased work on `dev` goes on a `hotfix/<id>` branch from `main`, is released through a pull request into `main`, and `main` is then merged back into `dev`. GitHub's default branch stays `main`, so the repository page shows what npm ships; contributions target `dev`.
- **Why:** `refactor/orchestration` named a refactor that is finished, and after `1.0.0`/`1.1.x` post-release fixes (the `1.1.1` README, roadmap status) were committed straight to `main`, which left the working branch behind it. One working branch and one release-only branch keeps both honest. Turned down: `main` as the working branch plus a separate release branch, which is conventional but would show unreleased docs on the repository page and invert the "`main` is what ships" rule the procedures already rely on.
- **Supersedes:** D-18. The working branch is renamed from `refactor/orchestration` to `dev` (same history, nothing lost: `refactor/orchestration`, `v2` and `codex-audit` were all merged into `main`), and `main`'s rule is tightened from "touched only at a release" to "moves only through a release pull request".
- **Ref:** [process.md](process.md), [procedures/release.md](procedures/release.md)

### D-38: Public name `dart_bindgen` everywhere
- **Status:** Refined by D-42
- **Scope:** global
- **Date:** 2026-12-19
- **Decision:** The project's public name is **`dart_bindgen`** everywhere a user meets it: the npm package and CLI command (unchanged), the GitHub repository (`codewithsam110g/dart_bindgen`, renamed from `codewithsam110g/dartify`; GitHub redirects the old URLs), the public site, the README and the docs. Solo-developer project (unchanged).
- **Why:** the npm name `dartify` belongs to an unrelated package for the same purpose (one version, `0.1.0`, published 2025-07-04, nothing since) that also installs a `dartify` command. A repository and a site called dartify send people to `npm i dartify`, which installs someone else's code. `dart-bindgen` and `dartbindgen` are unregistered on npm, and npm refuses new names that differ from an existing one only by punctuation. Turned down: keeping "dartify" as the project name and showing the install line everywhere (the confusion stays); asking the owner for the npm name (out of our hands, and a second rename if it works).
- **Supersedes:** D-01. The project name changes from dartify to `dart_bindgen` and the repository is renamed to match; the npm name, the command and the solo-developer setup do not change.
- **Ref:** `package.json`, D-39

### D-39: The public site
- **Status:** Refined by D-41 and D-46
- **Scope:** area: site
- **Date:** 2026-12-19
- **Decision:** The public site lives in **a separate public repository** and uses `dart_bindgen` only as a **published npm package**, never this repository's source. It is **fully static**: generation runs in the visitor's browser, and the example gallery is compiled with dart2js and dart2wasm in that repository's CI. It is hosted on **Cloudflare** at **`dart-bindgen.ssrk.dev`**. It depends on a public in-memory API from this package (planned for `1.2.0`).
- **Why:** an outside consumer tests what npm actually ships and catches packaging defects that importing this repository's source would hide (today `import "dart_bindgen"` runs the CLI, and `I-02` was found this way); site work also stays out of these docs and out of `main`. In-browser generation was measured in a spike: h3 and Leaflet, both targets, byte-identical to the CLI in headless Chrome, about 1.2 MB brotli, 55-130 ms per file. Cloudflare: the domain's DNS is already there and static requests are free without a cap. Turned down: a `site/` folder in this repository (needed an exception to the branch rule and hides packaging defects); generation on a server (cold starts, untrusted input on a server); Vercel (monthly bandwidth cap on the Hobby plan, while every playground visit downloads the TypeScript compiler).
- **Ref:** [issues.md](issues.md) (`I-02`, `RS-26`)

### D-40: The public API (`1.2.0`)
- **Status:** Refined by D-43 and D-45
- **Scope:** global
- **Date:** 2026-12-19
- **Decision:** From `1.2.0` the package has a **typed public API** with two entry points. **`dart_bindgen`** runs anywhere JavaScript runs: everything reachable from it imports no Node built-in, reads no `process`, never prints and never depends on a current directory. **`dart_bindgen/node`** adds the disk file system, input globbing and output writing. The API generates in one shot over a file system the caller supplies (in memory or on disk) and returns the generated files, every diagnostic (syntax, symbol generation, link and backend) and the structured reports as data, with an optional callback for the human-readable log lines. TypeScript's standard library is built in and exported; other packages' typings can be linked in, are read for types and are never emitted. **The CLI uses only these two entry points**, like an outside user; its watch mode (`-w`) is the one exception until a public build-session API ships in `1.3.0`. The IR, ts-morph and TypeScript objects never appear in a public type, and the package's `exports` block deep imports. Generated output does not depend on the file system or environment that produced it. Everything exported from the two entry points follows semver from `1.2.0`.
- **Why:** the public site (D-39) and any tool that embeds the generator need a library, and today the package's `main` is the CLI, so importing it runs the CLI. Keeping compiler objects out of the public types lets a later move to TypeScript 7's API (`RS-26`) happen without breaking users. Making the CLI a consumer keeps the CLI and the API from drifting. A browser spike (2026-12-19) showed the pipeline runs in a browser with output byte-identical to the CLI, and that a hidden `process.cwd()` dependency silently dropped a declaration (`I-02`), hence the strict boundary. The watch session was left for `1.3.0`: nothing in `1.2.0` needs it, and making it public freezes the incremental-build contract. Turned down: exporting `Transpiler` as it is (ts-morph types and Node-only paths in the public surface); separate browser and Node builds (two code paths that drift); exporting the IR (would freeze an internal contract, D-11).
- **Supersedes:** D-19 (refines it: `Transpiler` and its seams stay internal; the two public entry points sit in front of them).
- **Ref:** [milestones/API-1.md](milestones/API-1.md), [issues.md](issues.md) (`I-02`, `RS-26`)

### D-41: Ready-made bindings come from the site
- **Status:** Superseded by D-47
- **Scope:** area: site
- **Date:** 2026-12-19
- **Decision:** Ready-made, verified bindings for popular npm packages are built and published by the **site repository** (D-39) from the **published** `dart_bindgen` package: generated in both targets, checked with `dart analyze`, compiled with dart2js and dart2wasm and run where a runtime probe exists, and offered for download per package version and per `dart_bindgen` version. This repository ships no bindings; it keeps `pnpm real-packages` as its own release check.
- **Why:** bindings depend on the library's version, the generator's version and the target, so publishing them is a catalogue with its own cadence, and building them from the npm package tests what users actually get. Turned down: shipping bindings inside the npm package (Dart users don't install from npm, and every catalogue update would need a generator release); a pub.dev package per library for now (an ongoing commitment per upstream library; worth revisiting once the catalogue shows what people use).
- **Supersedes:** D-39 (refines it: the site also hosts the bindings catalogue).
- **Ref:** D-39

### D-42: Generated Dart says `dart_bindgen` too
- **Status:** Refined by D-43
- **Scope:** global
- **Date:** 2026-12-19
- **Decision:** `1.2.0` renames the project's name inside generated Dart: the support library file `dartify_support.dart` becomes `dart_bindgen_support.dart` (with its `library` line), and the fallback library name `dartify_<name>` (for files whose name is not a Dart identifier) becomes `dart_bindgen_<name>`; the internal keys `dartify-support` and `dartify:generated` follow for consistency. This is the **only** deliberate change to generated output in `1.2.0`: from then on, "`package:js` output is byte-identical to `1.0.0`" means identical once these names are mapped. It lands as its own change after API-1, checked by comparing every corpus with `1.1.1` under that mapping. The changelog tells users to regenerate into a clean folder and delete the old `dartify_support.dart`.
- **Why:** one name everywhere (D-38) is cheapest now, before the package is publicised and while no user depends on these names. Generated libraries import and re-export the support library themselves, so users only regenerate. Strictly it is a change to output files in a minor release; shipping it as `2.0.0` was turned down because nobody depends on these names yet. Keeping it out of API-1 keeps that brief's "no output change" proof exact.
- **Supersedes:** D-38 (refines it: the name now also covers generated Dart).
- **Ref:** D-05, D-36, D-38

### D-43: The next release is `2.0.0`, and `dart:js_interop` becomes the default
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-20
- **Decision:** The next release is **`2.0.0`**, not `1.2.0`. It carries the public API (D-40), the generated-name rename (D-42) and a new **default output: `--target js_interop`**. `package:js` output stays available with `--target package:js`, for projects coming from js_facade_gen, and both outputs are supported (what that means for the `package:js` output is a separate decision). The watch-session API planned for `1.3.0` becomes `2.1.0`. Wherever D-40 and D-42 say `1.2.0`, read `2.0.0`.
- **Why:** dart:js_interop is the interop Dart is moving to and the only one that compiles to WebAssembly, and on 26 real packages it compiles for all 26. Changing the default and renaming generated files both change what an existing user gets when they regenerate without new flags, which semver treats as breaking; a major version tells anyone on `^1.x` to regenerate deliberately, and npm does not upgrade them by itself (npm counted 667 downloads in the week after `1.1.1`, mostly release activity). Turned down: shipping it as `1.2.0` with a CHANGELOG note.
- **Supersedes:** D-05 (`package:js` is no longer the primary output or the default). Refines D-40 and D-42 (their version).
- **Ref:** D-36, D-40, D-42

### D-44: `package:js` output: working bindings in js_facade_gen's shape
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-20
- **Decision:** From `2.0.0`, `package:js` output aims to compile and work for the same libraries as `dart:js_interop` output (the measure: the 26 real packages of `docs/v2-real-packages.md` compile in both), while keeping js_facade_gen's shape of code, meaning the same names, classes and members a js_facade_gen user already calls, so that moving to dart_bindgen needs few code changes. The promise that `package:js` output is byte-identical to `1.0.0` ends with `2.0.0`: every change to `package:js` output is deliberate and recorded, and the js_facade_gen conformance cases (`test/conformance/ledger.json`, D-27) keep checking the shape. There is no flag that reproduces `1.x` output; the `1.x` line stays on npm (`npm i dart_bindgen@1`). The work is part of `2.0.0`, so every change to generated output lands in one major release.
- **Why:** people switch generators to get working bindings, not the same errors. 17 of the 26 packages fail in `package:js` output today because of Dart class rules (an override must accept its parent's parameter types, a field cannot share a name with a method, a class cannot inherit from itself) that the frozen output never handled; `dart:js_interop` output got the equivalent fixes in D-35. Turned down: a strict flag reproducing `1.x` output (a second, frozen emitter to maintain inside `2.x` for output `1.x` already provides); doing the fixes in a `2.x` minor (they are likely to change output that compiles today, as D-35 did).
- **Supersedes:** D-31 (refines it: parity stays a floor, and working output in both formats becomes the goal; ends for `2.0.0` the byte-identity promise stated with D-36).
- **Ref:** D-27, D-35, D-36, D-43, [v2-real-packages.md](v2-real-packages.md)

### D-45: Linked packages are emitted when they are used
- **Status:** Refined by D-54
- **Scope:** area: api
- **Date:** 2026-12-20
- **Decision:** Typings linked into the library API (an in-memory `node_modules`) behave exactly like `node_modules` on disk for the CLI: they are not inputs, but when the inputs use their types, bindings for those files are generated and returned (Leaflet with `@types/geojson` linked also yields `geojson/index.dart`). A package that is absent still gives the unresolved-reference diagnostics. D-40's clause "are read for types and are never emitted" is withdrawn.
- **Why:** the `1.1.1` CLI has always written bindings for the dependency typings the inputs reference, so that the inputs' bindings can import them; the Dart gate relies on those imports, and "never emitted" would have changed generated output and left the inputs' bindings with dangling imports. The planner's API-1 brief repeated D-40's clause; the implementer found the contradiction and kept the shipped behaviour (API-1 planner rulings, 2026-12-20). Turned down: a types-only mode for linked packages, which nothing needs yet.
- **Supersedes:** D-40 (refines it: corrects the clause on linked typings).
- **Ref:** [milestones/API-1.md](milestones/API-1.md)

### D-46: The site develops against a local build; it deploys only published versions
- **Status:** Accepted
- **Scope:** area: site
- **Date:** 2026-12-20
- **Decision:** While a dart_bindgen release is unpublished, the site repository may develop and test against a local build of the generator's `dev` branch (a packed tarball installed as its dependency), served and previewed locally. A public deployment of the site uses only a dart_bindgen version published on npm. The site's pages are named Examples (text examples), Live demos (running web apps built from generated bindings) and Generator (generation in the browser, formerly Playground).
- **Why:** the Generator and the live demos need the `2.0.0` library API, and testing them locally against `dev` unblocks that work without publishing a prerelease; deploying only published versions keeps the public site showing what users can install (D-39). Turned down: publishing `2.0.0-beta.1` on npm `next` only to unblock the site.
- **Supersedes:** D-39 (refines it: adds the local-development rule and the page names).
- **Ref:** D-39, D-40

### D-47: Verifiable ready-made bindings, installed with `dart pub` from the site
- **Status:** Refined by D-52, D-54, D-56
- **Scope:** area: site
- **Date:** 2026-12-20
- **Decision:** Ready-made bindings for supported npm libraries come from a public repository, `codewithsam110g/dart_bindgen-bindings`, which works like DefinitelyTyped but holds no hand-written code: one config per library (npm package, exact version, where its typings come from, the dart_bindgen version and flags) and a runtime test. CI generates the Dart, and users install it with `dart pub` from a package repository the site serves at `https://dart-bindgen.ssrk.dev/pub` (a `hosted:` dependency); nothing is published to pub.dev. Package names are `bindgen_<library>`, where `<library>` is the npm name lowercased with every other character turned into `_` (`h3-js` → `bindgen_h3_js`, `@codemirror/view` → `bindgen_codemirror_view`); an index file in the repository maps each npm package to its name, and CI refuses a duplicate. A package's major and minor version follow the library's, and its patch counts the bindings' own revisions. Packages carry `dart:js_interop` output. Every package must meet all of these, enforced by CI: it is generated only by CI from the recorded inputs; regenerating it from the same inputs gives byte-identical files; its typings match npm's integrity hash; the archive contains only `lib/**/*.dart`, `pubspec.yaml`, `LICENSE`, `README.md` and `CHANGELOG.md` (no `hook/`, no `bin/`, nothing else); the listing carries each archive's SHA-256; each archive has a signed GitHub build attestation; the typings' licence is permissive (MIT, BSD, Apache-2.0 or ISC) and travels with the package; and it passes `dart analyze`, dart2js, dart2wasm and its runtime test against the real library. At the `2.0.0` launch the repository offers the 26 libraries of `docs/v2-real-packages.md`, or the subset of them that meets the bar; after that, libraries are added by pull request. The live demos are a separate, smaller set chosen for being fun and showing variety; the two sets may overlap. Before anything is built, a spike confirms that `dart pub` accepts the repository served as static files.
- **Why:** the owner wants broad support, because ready-made bindings help everyone who would otherwise generate their own, but not as opaque downloads: a zip asks users to trust its contents. Building only in CI from public, recorded inputs, checking that the build reproduces, allow-listing the archive's files and having `dart pub` verify a published hash and an attestation let anyone check a package instead of trusting it. `dart pub get` runs no package code, and with `hook/` excluded installing a binding runs nothing. Turned down: zip downloads from the site (opaque, no versions); publishing to pub.dev (the owner does not want packages there, and names there are permanent and global); a registry of hand-written or hand-edited bindings (unreviewable at scale).
- **Supersedes:** D-41 (the bindings come from their own repository and are installed through `dart pub`, not offered as downloads).
- **Ref:** D-39, D-46, [v2-real-packages.md](v2-real-packages.md)

### D-48: `package:js` output on real packages (PJS policies)
- **Status:** Refined by D-49
- **Scope:** area: emitter
- **Date:** 2026-12-20
- **Decision:** To make `package:js` output compile with dart2js and have no analyzer errors (D-44), the `package:js` backend follows these rules. Each change is visible: a named diagnostic and a doc comment that says what the TypeScript declared.
  1. **Member-kind conflicts.** A type keeps its own members and its `extends` clause. An implemented supertype that brings, for a name the type already has, a member of the other kind (method against property or accessor) is left out (`HERITAGE_KIND_CONFLICT`); supertypes are taken in source order and the first is kept, and a left-out supertype's members no longer shape the type's overrides. The override chain distinguishes methods from properties everywhere, so a method never takes a property's type (fixes `I-05`).
  2. **Heritage Dart forbids.** D-35's rules apply: a supertype that reaches the type itself, through `Partial`, `Required`, `Readonly`, another supertype or a structural-conformance edge, is left out (`HERITAGE_CYCLE`); a supertype that would implement one generic type with a second set of type arguments is left out (`HERITAGE_GENERIC_CONFLICT`); an implemented supertype that is already the `extends` class is left out (`HERITAGE_DUPLICATE`); an `Array` or `ReadonlyArray` supertype is left out (`HERITAGE_DROPPED`).
  3. **No `covariant` in extensions.** A member emitted into the class's generated extension never carries `covariant`, and its parameter types are not widened, because extension members override nothing.
  4. **Override parameters.** An override accepts every positional parameter of every overridden declaration's emitted form, where a rest parameter counts as its expanded optional positions, and requires no more than the fewest any of them requires; this is applied down the whole chain.
  5. **Structural-conformance edges (`E-43`) stay.** Override checking, `covariant` and padding apply to them as to TypeScript heritage, so the class stays assignable where TypeScript allowed it. Only where that cannot compile is the edge accepted solely when the writable member's type and optionality match the declaration's, and the count of edges dropped that way is reported.
  6. **Bounds.** A type parameter keeps its bound when the bound names a project class or interface, or another type parameter; a bound that is an enum, a primitive or a hoisted anonymous type becomes a comment. A type argument that is not provably a nominal subtype of its bound (a `dynamic` included) is widened to the bound (`BOUND_WIDENED`). A supertype written as a type alias is resolved to the class or interface it names; an alias of an intersection keeps today's handling. Raw heritage clauses stay raw, and members re-emitted for a raw clause are written in the same raw view (TypeScript default type arguments are not substituted into them).
  7. **Import prefixes** avoid Dart's built-in identifiers and any member or parameter name declared in the library where the prefix is used; prefixes that compile today do not change.
  8. **Minted typedefs** are declared by the library that writes the type and imported, `show`-qualified, by every other library that uses them; the IR records the declaring file (the one change outside `emitter/packagejs/`, D-12 area).
  9. **Members a supertype requires.** A member emitted under another Dart name (an overload's `m_1`, a renamed `JS$m`) does not provide its plain name; when a supertype requires the plain name, the class restates it under that name. A farther writable property's setter requirement is not hidden by a nearer read-only member. A getter whose type is not a subtype of its setter's gets a setter of the getter's type (D-35's partner setter). When two supertypes declare one member with signatures Dart cannot unify, the class redeclares it with one that satisfies both, or else the later supertype is left out with a diagnostic. A member whose type Dart cannot relate to the concrete supertype member it implements (a named degradation, `dynamic`) is restated with the supertype's type.
  10. **Names.** An instance member named `dynamic` is emitted as `JS$dynamic`, like other names Dart reserves.
  11. **Stability.** `dart:js_interop` output does not change, and the `package:js` output of every package and gate corpus that compiles today stays byte-identical.
- **Why:** both PJS Phase A analyses (implementers A and B, 2026-12-20) traced the 1,617 analyzer errors on the 26 real packages to Dart class rules that the frozen 1.x output never met, and implementer A's prototype of rules 1 to 4, 6 (partly) and 8 took the errors to 241 and the compiling packages from 9 to 12 while leaving the 9 that compiled byte-identical. The rules reuse D-35's policies where Dart's rule is the same. Turned down: blanket strict import prefixes (they rename Leaflet's `geojson` prefix and break parity on the gate corpora); turning every bound into a comment (it changes output that compiles today and gives up type checks); widening the parameters of extension members (unnecessary, they override nothing); dropping structural-conformance edges on any optionality mismatch as the first choice (it loses the assignability `E-43` added the edges for).
- **Supersedes:** none (applies D-44; extends D-35's policies to `package:js` output).
- **Ref:** [milestones/PJS.md](milestones/PJS.md), D-24, D-35, D-44, `I-05`

### D-49: PJS policies as built (refines D-48)
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-12-20
- **Decision:** D-48 holds with these refinements, which the PJS implementation adopted wherever D-48's rule 11 (stability) conflicted with its other rules, or where D-48 left a case open:
  1. **`Array` heritage** (refines rule 2): an `Array` or `ReadonlyArray` supertype is left out of a concrete class, and of an interface or abstract class that declares one of `List`'s own members (`length`, `sort` and the like); otherwise `implements List<T>` stays, because it compiles (js_facade_gen reference case 14.5, `DSVParsedArray`).
  2. **Bounds** (refines rule 6): a type-parameter bound stays a comment and a hoisted-anonymous bound is kept, because output that compiles today depends on both; an argument is widened (`BOUND_WIDENED`) only toward a bound that resolves to a project class or interface; an alias of an intersection resolves to its first member, as its typedef does.
  3. **Raw clauses** (refines rule 6): members re-emitted for a raw clause are checked against both the TypeScript-default view and the raw view, and the raw text is written only where the default view is not valid Dart.
  4. **Import prefixes** (refines rule 7): checked per scope, a name declared on the same line or a member named like the prefix in a declaration that writes a name through that prefix.
  5. **Two more diagnostics.** `HERITAGE_MEMBER_CONFLICT` names rule 9's case where two supertypes cannot be unified and the later one is left out. `MEMBER_KIND_CONFLICT`: a type's own member of the other kind than the same-named member of its `extends` class is renamed `JS$name` and emitted in the extension, which D-44 prefers to leaving the `extends` clause out.
  6. **Platform kind conflicts.** A small table of `dart:html`'s `EventTarget` members and their kinds lets rule 1 see a supertype that clashes with a platform class; it is extended when another platform class turns out to matter.
  7. **monaco-editor** is generated with `--js-root monaco` for `package:js` output (its script defines the `monaco` global, and bare `Position`, `Range` and `Selection` collide with dart2js's native classes); the docs say so.
  8. **Diagnostics are for changes that lose something.** A member that is left out, widened or renamed gets a named diagnostic. A change that only adds (a restated member, a partner setter) gets none. A change to a member's type (for example an optional member taking its parent's non-null type) gets a doc comment in the output that gives the TypeScript type.
- **Why:** the PJS head-to-head (2026-12-20) ended with implementer A at 26 of 26 packages compiling in `package:js` output, 0 analyzer errors, `dart:js_interop` output byte-identical on all 26 packages, the 9 previously compiling packages and every gate corpus byte-identical; these refinements are what made rule 11 hold. Implementer B (23 of 26) reported 1,996 `MEMBER_RESTATED` warnings under a literal reading of D-48's "each change gets a diagnostic", which would bury users in warnings for changes that lose nothing; point 8 keeps diagnostics for what users need to know.
- **Supersedes:** D-48 (refines it).
- **Ref:** [milestones/PJS.md](milestones/PJS.md), D-44, D-48

### D-50: js_interop restates every conflicting Dart name (refines D-35)
- **Status:** Accepted
- **Scope:** area: v2
- **Date:** 2026-12-20
- **Decision:** **Refines D-35's restatement.** In `dart:js_interop` output, an extension type restates every Dart member name that two or more of its supertypes provide from different declarations and that the type does not declare itself, counted per Dart name, not per JavaScript key: each `_N` name of an overloaded method, each name of a key the type declares only some names of, and the `call` method that two supertypes' call signatures both reach. A getter and the setter it is paired with count as one declaration. The restated member comes from the nearest provider (`extends` before `implements`, source order within a clause), in that provider's environment, with D-35's partner-setter rules for accessors and D-34's rule that a restated `call` binds the first signature. Where the inherited signatures disagree, the nearest one wins on that type. A restatement carries no diagnostic (D-49 point 8: it loses nothing).
- **Why:** Dart rejects an extension type that inherits one name from two extension types (`EXTENSION_TYPE_INHERITED_MEMBER_CONFLICT`). Restating by JavaScript key restated only a key's first member, so the other `_N` names stayed inherited from both supertypes: 72 errors in phaser read through a symlinked path (I-08), and the same failure in synthetic cases without that path. Counting per name also removed five restatements in maplibre-gl that had a single provider. Extension types do not check a redeclaration against the members it hides, so the nearest signature compiles whatever the others are. Alternative turned down: leaving one supertype out (`HERITAGE_DROPPED`), which loses assignability for a naming clash.
- **Ref:** I-08, [milestones/I-08.md](milestones/I-08.md), `src/engine/emitter/jsinterop/declarations.ts` (`conflictingMembers`), `def_files/synthetic/jsinterop/realworld/`, `test/jsinterop-backend.test.ts`

### D-51: One identity per file: its real path
- **Status:** Accepted
- **Scope:** area: pipeline
- **Date:** 2026-12-20
- **Decision:** A declaration file has one identity per run: its real path when the `FileSystem` supplies `realpath` (the Node file system does), the given path otherwise. Inputs are loaded by that path, so the program holds one entry per file however it was reached. The identity names the file wherever the pipeline compares files: the input, dependency and standard-library sets, FQNs (D-21), the export graph, file order for global ownership (HD-06), watch caches and the link report's FQNs. The spelling the user gave names it in output paths and messages: an input by its own spelling; a file reached only by its real path under a symlinked input's directory as if reached through that directory; any other real-path-only file through the longest symlinked directory prefix the inputs' spellings pass, and by its real path where there is none. Without `realpath` (the memory file system, a browser) every rule is the identity, and behaviour is unchanged.
- **Why:** TypeScript reaches a symlinked file by its real path (a `/// <reference types>` directive, an import), so a file given through a symlink (pnpm's `node_modules`, `/tmp` on macOS) was registered twice, parsed twice and its members doubled, and dependency placement followed the spelling (I-09). Measured on the 26 real packages: output through `/tmp` and through `/private/tmp` is byte-identical in both targets, and a pnpm install compiles 26 of 26. Alternative turned down: TypeScript's `preserveSymlinks`, which keeps resolving from the symlinked location, where a pnpm package's imports of its own dependencies do not resolve (shown by `test/api/symlinks.test.ts`).
- **Ref:** I-09, [milestones/I-09.md](milestones/I-09.md), `src/resolution/identities.ts`, `src/resolution/run.ts`, `test/api/symlinks.test.ts`, `test/api/identities.test.ts`, `test/watch-differential.test.ts`

### D-52: Bindings archives on GitHub Releases, built with the published generator (refines D-47)
- **Status:** Accepted
- **Scope:** area: site
- **Date:** 2026-12-20
- **Decision:** **Refines D-47.** Each package archive is a release asset of `codewithsam110g/dart_bindgen-bindings`, uploaded and attested by the CI run that built it, and never replaced. The site serves only the `dart pub` JSON index at `/pub`: its `archive_url` points at the release asset and its `archive_sha256` is that asset's hash. Launch packages are built in CI with the published `dart_bindgen` `2.0.0` from npm. Until it is published, the repository is developed against a local build of the generator, and such builds are marked as not publishable; CI refuses to release them. The repository is built locally first (brief BND-1); the owner creates the GitHub repository when the pipeline works, and CI and attestations are tested then.
- **Why:** a release asset cannot change after it is published and is attested by the run that built it, so the site carries no binaries and its deploys do not grow with every package version; a published generator lets anyone reproduce a package with a plain npm install. Turned down: archives served by the site (binary churn in the site repository); building from a generator commit (not reproducible with a plain install). Still to verify, in BND-1: `dart pub` downloading an archive from another host than the index (pub.dev itself serves archives from separate storage).
- **Ref:** D-46, D-47, [milestones/BND-1.md](milestones/BND-1.md)

### D-53: A declaration without an annotation takes the checker's type
- **Status:** Accepted
- **Scope:** area: pipeline
- **Date:** 2026-12-20
- **Decision:** A property, variable or parameter written with an initializer instead of a type annotation (`readonly canBundle = true;`, `declare const LIMIT = 10;`, `readonly kind = Kind.A;`) takes the type the TypeScript checker gives it, lowered as a written type would be: a literal keeps its kind, a widened primitive its base type, an enum member becomes its enum. The initializer expression is never read (D-08). A checker type with no Dart form degrades to a named typedef with the reason `Inferred` (D-09, D-10). Output that compiled at `1.1.1` changes where it held such a bare `dynamic`: D-10 overrides D-48 rule 11 for this case, and every changed file is in the parity allow-list with the cause `I-04 (D-10)`; the allow-list now also covers the conformance cases and the CLI lines.
- **Why:** the bare `dynamic` (and `JSAny?` in `dart:js_interop` output) was a D-10 violation in both outputs and caused real errors (pixi.js's `canBundle` against supertypes that declare `boolean`, I-04). The checker answers cheaply, as it does for `typeof x` (`T-14`). Turned down: reading literal initializers from the syntax (D-08; it misses enum members and TypeScript's widening rules).
- **Ref:** I-04, [milestones/I-04.md](milestones/I-04.md), `src/engine/parser/type/inferred.ts`, `test/decl/inferred-types.test.ts`, `def_files/synthetic/i04/`

### D-54: Bindings packages bundle their linked typings (refines D-45, D-47)
- **Status:** Accepted
- **Scope:** area: site
- **Date:** 2026-12-20
- **Decision:** A ready-made bindings package carries the generator's bindings for every typings package its library links (`@types/leaflet` pulls in `@types/geojson`, whose bindings go into `bindgen_types_leaflet`'s `lib/`). Each linked package is pinned in the library's config with its exact version, integrity hash and licence, meets the same licence bar, and its licence text is appended to the package's `LICENSE` under its own heading.
- **Why:** the generator writes linked bindings beside the library's and imports them by relative path (D-45); depending on a separate `bindgen_` package instead would need the imports rewritten after generation, so `lib/` would no longer be pure generator output and "rebuild it yourself from a plain install" (D-47, D-52) would stop holding. Cost: a linked library is copied into each package that links it, and the copies are different Dart types. Revisit if many of the supported libraries link the same package, or if the generator gains an option to map a typings package to a Dart package.
- **Ref:** D-45, D-47, [milestones/BND-1.md](milestones/BND-1.md), `dart_bindgen-bindings/docs/design.md`

### D-55: The bindings archive format
- **Status:** Accepted
- **Scope:** area: site
- **Date:** 2026-12-20
- **Decision:** A bindings archive is a ustar tar with sorted entries, mode `0644`, owner `0:0` without names, a fixed mtime (`1985-10-26T08:15:00Z`, npm's constant), no directory entries and no path that needs an extended header, gzipped with a hand-written header (no name, no time, OS byte 3) around a deflate stream from a pure-JavaScript library pinned by the lockfile (`fflate`). The build record carries the tar's SHA-256 as well as the archive's, and a golden-hash test makes any change to the format visible. Released versions are never replaced (D-52), so changing the compressor or the format needs a new decision.
- **Why:** byte-identical rebuilds (D-47) need every byte fixed; Node's `zlib` output depends on the machine's zlib build (Leaflet's tar compressed to 26,398, 26,348 and 27,012 bytes on three zlibs), so a rebuild elsewhere would not match. A pure-JavaScript deflate pinned by the lockfile gives the same bytes on every machine; this is shown on one machine so far, and the first CI run checks it across runners.
- **Ref:** D-47, D-52, [milestones/BND-1.md](milestones/BND-1.md)

### D-56: What the bindings checks promise (refines D-47)
- **Status:** Accepted
- **Scope:** area: site
- **Date:** 2026-12-20
- **Decision:** **Refines D-47 with what BND-1 measured.** (1) Names: the leading `@` of a scope is dropped before D-47's rule applies, and `@types/` stays in the name (`@codemirror/view` → `bindgen_codemirror_view`, `@types/leaflet` → `bindgen_types_leaflet`), so `x` and `@types/x` cannot collide. (2) An Apache-2.0 `NOTICE` travels inside the one `LICENSE` file, under its own heading, so the archive's file allow-list stays as D-47 gives it. (3) "Clean" means `dart analyze --fatal-infos --fatal-warnings` with the pinned Dart and `web` versions. (4) The runtime test compiles the program with dart2js and runs it in headless Chrome against the real library, compared with a JavaScript oracle and committed expected output; dart2wasm compiles only. (5) What a hash protects: `dart pub` refuses an archive that does not match the index's `archive_sha256`, and `dart pub get --enforce-lockfile` refuses one that does not match `pubspec.lock`; a plain `dart pub get` against a changed archive whose index entry was changed too accepts it and rewrites the lock. The docs therefore tell users to install with `--enforce-lockfile` where installs must repeat, and to check the build attestation (`gh attestation verify`) as the independent proof; no page promises more.
- **Why:** each point is what the BND-1 trial showed with real `dart pub` runs (Dart 3.13.5), so D-47's shorter wording would otherwise promise more than the tools do.
- **Ref:** D-47, D-52, [milestones/BND-1.md](milestones/BND-1.md)

### D-57: `dart:js_interop` overloads are named after their distinguishing literal (RS-32)
- **Status:** Refined by D-65
- **Scope:** area: v2
- **Date:** 2026-12-20
- **Decision:** In `dart:js_interop` output, an overload group (one owner, one JavaScript name: a top-level function, an instance or a static method group) whose first distinguishing parameter position holds a single string-literal type in two or more overloads names each such overload `<name>_<key>`, where `<key>` is the literal as a lowerCamelCase Dart identifier (`"collisionStart"` → `on_collisionStart`, `"mouse-down"` → `mouseDown`, `"pointer:up"` → `pointerUp`). Type aliases resolve to their literal; a single literal made nullable (`null | "x"`) keys, a union of two or more literals does not. The JavaScript name bound is unchanged, and a subtype that redeclares or restates the group (D-50) gets the same names. Every other overload keeps today's numbered name, unchanged (`on_23` stays `on_23`), so numbered names agree between the two outputs and with `1.1.x`. A key that is empty, not an identifier after conversion, a reserved word, or equal to another name of the type (another literal's key, in which case every overload involved falls back; another member; an inherited or restated member under another JavaScript key) falls back to the numbered name. Constructors' factories and call signatures are not keyed (they do not use the numbered scheme). The semantic layer stores each overload's name base (`overloadBase`, D-11 forbids splitting an identifier) and the backend derives the keyed name. `package:js` output keeps the numbered names byte for byte (D-44, D-48 rule 11).
- **Why:** numbered names hide meaning where TypeScript tells overloads apart by an event or mode string: matter-js's `Events.on` was `on_1` to `on_23`, and code had to call `on_14` for `"collisionStart"`. `2.0.0` is the one release where `dart:js_interop` names may change; `package:js` output stays the js_facade_gen drop-in. On the 26 real packages 120 overloads take literal names (Leaflet 84, matter-js 18, phaser's bundled matter 16, pixi.js 2) and 9 fall back. Turned down: renaming in both outputs (breaks code ported from js_facade_gen and 1.x `package:js`); renumbering the remaining overloads (more churn for no gain); keying by type, enum or boolean (203, 0 and 3 groups on the 26 packages; type names as keys raise their own collision questions, left for later).
- **Ref:** RS-32, [milestones/OVL.md](milestones/OVL.md), `src/engine/emitter/jsinterop/overloads.ts`, `src/engine/semantic/names.ts`, `def_files/synthetic/ovl/`

### D-58: `--root-is-default`: the root's value is the default export
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-12-20
- **Decision:** **Refines HD-17.** With `--js-root R` (or a module's `export as namespace R`), the option `--root-is-default` (library API `rootIsDefault`) says the root's value is the module's default export itself: `export default X` binds `R`, and a namespace default's members bind `R.<member>`. Without the option every binding is as before (`R.default`). Both targets. The generator never guesses which convention a script build follows; hls.js and konva are generated with the option (`tools/realPackages.ts`).
- **Why:** some script builds set the global to the module object (then `R.default` is right) and others to the default export (hls.js's `window.Hls` is the class), and the typings cannot tell them apart; a wrong guess compiles and fails at runtime (I-16, D-14). Turned down: detecting the convention from the typings' shape (unreliable), changing the default binding (breaks the libraries that follow the module-object convention).
- **Ref:** I-16, [milestones/EXP.md](milestones/EXP.md), `src/engine/emitter/packagejs/routes.ts`, `def_files/synthetic/exports/exp/`

### D-59: Exports resolve the way the checker resolves them
- **Status:** Refined by D-65
- **Scope:** area: emitter
- **Date:** 2026-12-20
- **Decision:** **Refines HD-17 and HD-18.** (1) A name an explicit `export { … }` list re-exports is exported from the declaration that list names, over any `export *` it disagrees with; the Dart `hide` lists follow the export graph (I-17). (2) A public-name alias whose declaration has no runtime route binds the name its export list gives, not the declaration's local name (I-17: chart.js's `Chart._default` became `Chart.Interaction`; the same rule changed one ol and two three.js libraries). (3) A barrel whose only export is `export default X` or `export = X` of a rendered declaration is written and re-exports it under the declaration's Dart name (I-18). (4) `export = X` and `export default X` resolve `X` through the module's own bindings and then the globally visible declarations, as the checker does; export lists keep no global fallback (TypeScript's TS2661) (I-19).
- **Why:** each was a library that compiled but did not bind what its runtime has, or wrote no entry at all (chart.js, konva, jQuery), shown by running Dart against the real builds in Chrome. Output that compiled with `1.1.1` changes only where it bound a name the runtime lacks, each file listed in the parity allow-list.
- **Ref:** I-17, I-18, I-19, [milestones/EXP.md](milestones/EXP.md), `src/symbol/exports.ts`, `src/engine/emitter/packagejs/{index,routes,publicNames}.ts`

### D-60: An interface and a class of one name are one type, merged by TypeScript's rule
- **Status:** Accepted
- **Scope:** area: pipeline
- **Date:** 2026-12-20
- **Decision:** **Refines D-12.** An interface and a class of one name are one Dart type, merged by TypeScript's declaration-merging rule (TS2428): the merged type's type parameters are the union of the declarations' lists by position; names must agree at every position, a constraint or default one half writes is the merged parameter's and two that differ are incompatible, and a declaration may omit trailing parameters only when each omitted one has a default. The class keeps its constructors, statics and kind and gains the interface's members, and heritage from both declarations applies. A merge TypeScript refuses (differing names, constraints or defaults, an omitted parameter without a default, or the same member key and kind with different types, TS2717) stays refused, both halves kept, with `DECLARATION_MERGE_CONFLICT`. Methods never conflict (they form an overload group). A type reference the parser resolves through the checker's fallback keeps the checker's symbol only when its name matches the written name, because the checker answers a merged class's own heritage clause with the interface half's heritage.
- **Why:** the merge accepted only identical parameter lists, so pixi.js's `Container` and `Application`, three.js's `Material` and chart.js's `Scale` became two types each, and subclasses such as `Graphics` inherited only the empty interface half (I-20). A pixi.js program that creates a `Graphics`, sets `x` and adds it to a `Container` now runs in Chrome against the real build in both outputs, with no casts.
- **Ref:** I-20, [milestones/I-20.md](milestones/I-20.md), `src/engine/semantic/merge.ts`, `src/engine/parser/type/typeRefernce.ts`, `def_files/synthetic/i20/`

### D-61: A `package:js` override bound Dart cannot match is a comment
- **Status:** Superseded by D-63
- **Scope:** area: emitter
- **Date:** 2026-12-20
- **Decision:** **Refines D-48 (rule 6) and D-49 (point 2).** When an override's type parameter has a bound that the overridden method's type parameter at that position does not have in Dart (it kept its bound as a comment), the override's bound is left out too and recorded in a comment beside the member; Dart requires an override's type-parameter bounds to match the overridden method's. Instance members with the same number of type parameters only.
- **Why:** once I-20 merged pixi.js's `Container`, six genuine overrides (`RenderLayer`, `ParticleContainer`) with `U extends Container` became invalid overrides of a base whose bound is a comment, and dart2js refused them. No other package has such an override.
- **Ref:** I-20, D-48, D-49, `src/engine/emitter/packagejs/declarations.ts` (`overrideBounds`)

### D-62: A library exports a declaration with everything written for it, under the names its library uses
- **Status:** Refined by D-65
- **Scope:** area: emitter
- **Date:** 2026-12-25
- **Decision:** **Refines D-59 and HD-18.** Every `show` and `hide` list is written from the public names the declaring library really wrote for a declaration: every overload, the type beside a value, a class's extension, and statics bound beside it. A renamed class brings the original's extension and statics, because a `typedef` cannot carry them. A literal overload keeps its key under a new name (`export { on as listen }` gives `listen_click`). The overloads of a re-exported `_fn` have the declaring library's names (`$fn_1` in `dart:js_interop` output, `JS$_fn_1` in `package:js` output, HD-30); a renamed export (`fn as _x`) is `JS$_x_1`. This adds names to barrels whose output compiled with `1.1.1`; none was removed from the 26 real packages (138 added). It overrides D-48 rule 11 for those files, which the parity allow-list names.
- **Why:** barrels were written from other names than the library's own, so overloads were listed under names that no longer existed and extension members could not be called through a barrel (RC2-002 to RC2-004). One `dart:js_interop` name changes against 1.1.x: a barrel's `JS$_fn_1` becomes `$fn_1`, the name `export *` already gave it.
- **Ref:** [HG-9](hardening/milestones/HG-9.md), `settleReExports` in `src/engine/emitter/packagejs/index.ts`

### D-63: A `package:js` override has the type parameters its overridden method has in the output
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-12-25
- **Decision:** An override takes the number and the bounds of its type parameters from the method at the top of its chain, as that method is written in the output, at any depth. Where that differs from TypeScript, the override has a comment and a `BOUND_WIDENED` diagnostic (D-61 gave the comment only). Supertypes whose generic methods no single override can match are not kept together: the further one is left out with `HERITAGE_MEMBER_CONFLICT`. What a class inherits is read from the class bodies written above it, so a member renamed into an extension (D-49 point 5) hides nothing below, and a rename never lands on a name that is taken (`JS$bar_2`).
- **Why:** the rules looked one level up and at the declarations, so a third level, a second bound or an earlier rename gave Dart the compiler rejects (RC2-010, RC2-012). The new rule changes one file of the 26 real packages and none of the gate corpora.
- **Supersedes:** D-61. It compared an override with the nearest overridden method's declaration, which is right only when that method kept its own bounds.
- **Ref:** [HG-10](hardening/milestones/HG-10.md), `genericsRoot` and `matchBounds` in `src/engine/emitter/packagejs/declarations.ts`

### D-64: What a watch session never reuses
- **Status:** Accepted
- **Scope:** area: pipeline
- **Date:** 2026-12-25
- **Decision:** **Refines D-16.** A statement whose types come from the TypeScript checker (`typeof`, an intersection, a type taken from an initializer (D-53), a computed enum value) is never replayed from the cache, and a file that holds one is regenerated when anything it imports changes, directly or not. The statement cache of a file is used only when that file is the single one edited and no import can resolve elsewhere. When a symlink the session read through is removed or points somewhere else, or a changed path is a directory, the session starts over with a cold build.
- **Why:** the cache guessed from names in the text which values a type depends on, and missed initializers, chains, imports and augmentations (RC2-009); a removed link changes no file the session holds (RC2-008). Cost, measured with `pnpm bench`: editing a file most of three.js imports rebuilds 42 files instead of 1. Turned down: following the checker's dependencies exactly (it does not report them), and re-reading only the importers of a removed link (it crashed inside ts-morph).
- **Ref:** [HG-11](hardening/milestones/HG-11.md), `src/watch.ts`, `statementReadsChecker` in `src/engine/phase/symbolGeneration.ts`

### D-65: A made-up name gives way to an exported one
- **Status:** Refined by D-66
- **Scope:** area: emitter
- **Date:** 2026-12-25
- **Decision:** **Refines D-57, D-59 and D-62.** Some Dart names are made up, because TypeScript has one name where Dart needs several: a numbered overload (`g_1`), a literal-keyed one (`listen_click`), either of them under an export's new name. (1) A made-up name never takes a name the library exports in TypeScript, whether it declares it, lists it or gets it through `export *`. A literal key that clashes falls back to its number, and a number that clashes gets the next free suffix, as it does inside one file. (2) A declaration that is re-exported without a new name keeps the names its own library wrote (`fn_1_2`), whatever they are. (3) An explicit export of a name hides everything a star brings for that TypeScript name, however the other library spells its overloads. Both outputs. It overrides D-48 rule 11 for a library where 1.1.1 hid an exported name behind a made-up one; none of the 26 real packages has such a library.
- **Why:** the export lists compared Dart spellings, so a real export disappeared without a diagnostic, or a name was bound to another function (CL5-001, CL5-002, CL5-008). Turned down: a diagnostic in place of the name (the export would still be missing), and settling this after `2.0.0` (it would rename public bindings).
- **Ref:** [HG-12](hardening/milestones/HG-12.md), [audit 05](hardening/audits/05-closing-01ceeb2/README.md)

### D-66: What a library's `export *` hides is read from TypeScript's export tables
- **Status:** Refined by D-67
- **Scope:** area: emitter
- **Date:** 2026-12-25
- **Decision:** **Refines D-65.** Every Dart name a star brings is followed to its declaration and the TypeScript name it is written under, and that pair is looked up in what the module exports. (1) A pair the module exports is visible, and wins its Dart name against anything that is not. (2) A name the star's target exports and this module does not, because it declares or lists another one or because two stars disagree, is hidden under every spelling. (3) Anything else stays visible: an unexported type a signature uses, a namespace's member (an explicit export does not hide those). An unexported value gives its Dart name to an exported declaration; an unexported type keeps it. D-65 point 2 is for overloads: another declaration that its library had to rename keeps its TypeScript name in an export list. A list that names something ambiguous gets the first star's declaration, as in the checker.
- **Why:** `hide` lists were built from spellings and from lists of special cases; in random programs checked against TypeScript one in three lost an exported name. pixi.js gets `System` and `MaskMode` back; nothing else in the 26 packages changes. Turned down: letting an unexported type give way too (it would rename a type maplibre-gl's signatures show, I-25).
- **Ref:** [HG-12](hardening/milestones/HG-12.md), `resolveExports` in `src/engine/emitter/packagejs/index.ts`, `test/decl/export-names.test.ts`

### D-67: A public name belongs to the public declaration
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-12-25
- **Decision:** **Refines D-66, replacing its rule that an unexported type keeps its name; extends the `JS$` rule for a type and a value of one name.** A Dart name that TypeScript exports from a module belongs to that export. Anything else the library writes gives way, whatever it is, and only where the two clash. (1) A private interface or type alias that TypeScript calls identical to the public declaration is not written: every use of it is a use of the public one. (2) Any other private declaration is `Name$private`, with a doc comment that names its file and says it is not the exported `Name`; so is a private type that would have had a number because its name is kept for something written beside another declaration. (3) A namespace's member is qualified by its namespace first (`B_Point`), as it already is inside one file. (4) A type dart_bindgen makes up (`StringOrNum`, `Anon_…`) and an overload take the next free number. (5) A class beside a function, or beside a global variable, of its name is `Name` and the other `JS$Name`, as for any type and value of one name. (6) After a render every name a module exports is followed to its declaration, and one that does not lead there is the diagnostic `EXPORT_NOT_REACHABLE`.
- **Why:** a private type hid a public one of the same name in every combination tried, and in maplibre-gl (`Point2D`, I-25); its main class came out as `Point_2` beside a function of that name. A number says nothing to a reader. Turned down: `Name_2` (the user: awkward, since users see only the public one); a hash (unreadable); Dart's private `_Name` (a caller could not create a value a public signature takes); renaming every private type, or writing them to another file (it changes output that works, for a rare clash); leaving it for a later version (names freeze at `2.0.0`).
- **Ref:** [I-25](milestones/I-25.md)

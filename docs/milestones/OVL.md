# OVL brief: overloads named by their distinguishing literal (RS-32)

**Status:** Done (2026-12-20, merged into `dev`)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode).
**Branch:** a worktree the planner creates from `dev` after this brief's commit.
**Decisions:** D-05, D-11, D-34, D-35, D-42, D-43, D-44, D-48 (rule 11), D-49, D-50, D-53. Read each entry in
`docs/decisions-log.md` (`### D-NN`).
**Read first:** `docs/process.md` (guardrail P6 and Verification), `docs/decisions.md`, this brief, the log entries
above, the RS-32 row in `docs/issues.md`, `README.md` (the lines about overloads, `f_1`, `m_1`).
Code: `src/engine/semantic/names.ts` (`renameOverloads` and the member overload naming), `src/engine/emitter/jsinterop/`
(where members and functions are named and restated, D-50), `src/ir/` (the name fields, D-11), `test/api/parity.test.ts`,
`test/api/parity-allowlist.json`, `tools/realPackages.ts`.

## Outcome

In `dart:js_interop` output (the default, D-43), an overload that TypeScript tells apart by a string-literal parameter
is named after that literal: matter-js's `Events.on(object, "collisionStart", callback)` is `on_collisionStart`, not
`on_14`. `package:js` output keeps today's numbered names, so code written against js_facade_gen-shaped bindings keeps
compiling (D-44, D-48 rule 11). The owner approved this change for `2.0.0`, the one release where names may change.

## The policy (pinned; details you find open go into a proposed decision)

1. **Which overloads.** In one overload group (one owner, one JavaScript name: a top-level function, a method, a static
   method, a constructor's factories if they are named the same way), find the first parameter position where at least
   two overloads have a single, distinct string-literal type. Each overload whose parameter at that position is a single
   string literal is *literal-keyed*. Resolve type aliases to a literal the way the rest of the pipeline does; a union of
   literals does not key.
2. **The name.** A literal-keyed overload is `<name>_<key>`, where `<key>` is the literal as a lowerCamelCase Dart
   identifier (`"collisionStart"` → `collisionStart`, `"mouse-down"` → `mouseDown`, `"pointer:up"` → `pointerUp`). The
   JavaScript name it binds is unchanged.
3. **The rest.** Overloads that are not literal-keyed keep today's naming scheme, numbered among themselves in source
   order.
4. **Fallback.** If a key is empty, is not a valid identifier after conversion, is a reserved word, or would make two
   names in the type equal (another literal's key, another member, an inherited or restated member, D-50), the
   overloads involved keep numbered names; say what you chose for the corner you find.
5. **Hierarchies.** A subclass or implementing type that redeclares or restates the same overloads gets the same names,
   so overrides and D-50 restatements stay consistent.
6. **Identity in the IR.** Do not overwrite source names and never recover a name by splitting a Dart identifier (D-11);
   the `dart:js_interop` name is a separate output name from the one `package:js` output uses.

## Items

| ID | Item |
|----|------|
| OVL-1 | **Implement the policy** for every overload kind (P6): top-level functions, instance and static methods, constructors and factories, call signatures, and overloads reached through D-50 restatement or D-48/D-49 machinery in `dart:js_interop` output. List each kind and how it is handled. |
| OVL-2 | **Tests, shown failing on the unchanged code.** A fixture under `def_files/synthetic/` with: an event-style group (`on(name: "a", cb)`, `on(name: "b", cb)`, `on(name: string, cb)`); keys that need conversion (`"mouse-down"`, `"pointer:up"`); a key that collides and falls back; a literal at the second parameter; a subclass that redeclares the group; a top-level function group; a union of literals that must not key. Through the Dart gate in both targets, with unit tests pinning the names. |
| OVL-3 | **Output that changes.** `package:js` output is byte-identical everywhere (gate corpora, conformance, parity, the 26 real packages). Every `dart:js_interop` file that changes is listed with its reason; a parity case that changes goes into `test/api/parity-allowlist.json` under `js_interop` with the cause `OVL (RS-32)`. On the 26 real packages (`pnpm real-packages --modules /tmp/pjs-real/node_modules --target js_interop --out /tmp/ovl-*`, before and after), report per package how many overloads got literal names and how many fell back, and 26 of 26 must still compile. Show matter-js's `Events.on` names. |
| OVL-4 | **Docs.** `README.md`'s overload lines (both outputs), `docs/architecture.md` where naming is described, and the RS-32 row in `docs/issues.md` (status `Fixed (OVL brief)`). Propose changelog lines and the wording of the decision; don't edit `CHANGELOG.md` or the decision log. |

## Allowed dependencies

None.

## Non-goals (binding)

- Any change to `package:js` output.
- Overloads distinguished by anything other than a string literal (numbers, enums, booleans, types): report how common
  they are on the 26 packages, as a proposal.
- The site and its demos (the planner refreshes them after the merge), the version, `CHANGELOG.md`.
- No git operations that change state in the repository.

## Acceptance

1. The full gate in `docs/process.md` → Verification passes, plus `pnpm test:parity`, `pnpm test:browser` and
   `pnpm test:stress`.
2. The OVL-2 fixture and tests exist and are shown failing on the unchanged code.
3. OVL-3: `package:js` output byte-identical everywhere; every changed `dart:js_interop` file listed; 26 of 26 compile;
   matter-js's `Events.on` overloads carry their event names.

## Planner rulings

**2026-12-20, review of the report (Qwen4).** Accepted; recorded as D-57. Rule 3 is read as the implementer did: the
overloads that are not keyed keep today's numbers, not renumbered (the brief's wording was ambiguous; keeping them means
numbered names agree between the two outputs and with `1.1.x`). Fallback choices accepted (a reserved word checked
after conversion, keys that clash fall back together, a nullable single literal keys). Planner checks: `package:js`
output byte-identical on the 26 packages and every corpus (the one new `package:js` allow-list entry is the new `ovl`
fixture under D-48 rule 3, whose `1.1.1` output does not compile); `dart:js_interop` changes limited to four real-package
files and three corpus files; 26 of 26 compile in both targets. Left for later: keying by type, enum or boolean
(survey in the report), and aligning `planPublicNames` alias suffixes with keyed names (cosmetic). Follow-ups outside
this repository: the site's demos and the bindings repository's runtime tests switch to the new names after this merge.

## History

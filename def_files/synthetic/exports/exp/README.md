# EXP fixtures: what the runtime has (I-16 to I-19)

Hand-written inputs for the default-export, explicit-re-export and `export =`
work (brief EXP). Each file is one shape of a defect the BND-2 runtime tests
found: `dart analyze` and dart2js accepted all of them, and the bindings still
failed at runtime or were missing. `test/decl/export-dispatch.test.ts` and
`test/linker/export-graph.test.ts` show each shape failing on the code before
the fix; the Dart gates analyze the generated libraries and compile them.

- `class-default`, `function-default`, `import-default`, `shared-default`,
  `ns-default`, `renamed-default` are generated with `--js-root Root
  --root-is-default` (the `exp_defaults` set): the script build's global is
  the default export itself (hls.js's `window.Hls`, konva's `window.Konva`),
  so the default binds `Root`, not `Root.default`. `shared-default.d.ts` is
  deliberately not an input: like konva's `_FullInternals`, the imported
  default's declaration is a dependency. Without the option every shape keeps
  its `Root.default` binding.
- `stars-*`, `star-types-*` are generated without a root (`exp_stars`): two
  `export *` plus an explicit re-export of the name they disagree on
  (chart.js's `dist/types.d.ts`). The entry library exports the explicit
  re-export's declaration and hides the star's; without an explicit re-export
  the name stays exported by neither.
- `barrel-*`, `gref-*`, `unresolved-default` are generated without a root
  (`exp_barrel`): a barrel whose only export is `export default X` of an
  imported name (konva's `lib/index.d.ts`) writes its library and re-exports
  the declaration; `export = X` with `X` declared in a file reached through
  `/// <reference path>` (@types/jquery) resolves the way the checker does —
  the module's scope, then the global one. A default of a name nothing
  declares still writes no library and reports `MODULE_EXPORT_UNRESOLVED`.
- `alias-*` are generated with `--js-root Root` (`exp_alias`): a dependency's
  alias of a default-export pattern (`_default`, as chart.js's compiled files
  spell it) whose public name the entry resolves to another declaration. The
  alias binds `Root.Interaction` — the name its export list gives — not
  `Root._default`, which no runtime has.

`consumers/exp_consumer.dart` uses every name these libraries promise and is
analyzed with the generated libraries by `pnpm test:dart`.

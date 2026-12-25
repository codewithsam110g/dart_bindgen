# I-20 fixture: an interface merged with a class is one Dart type

Hand-written inputs for declaration merging of an interface and a class of one
name (issue I-20). `test/dart/fixtures.ts` registers `i20` as a Dart gate set;
`test/linker/semantic.test.ts` pins the merged symbols; the runtime probe below
runs under both Dart gates.

- `merge.d.ts` is a module with the shapes that were two Dart types before the
  fix: the issue's reproduction (`Box` + `Box_2`, `Crate` missing `value`),
  pixi.js's `Container` shape (the interface's type parameter without the
  class's default), heritage from both declarations (`Holds`), and a merged
  interface + class + namespace (`Counted`).
- `globals_a.d.ts` / `globals_b.d.ts` are script files: the interface half and
  the class half of one global, merged across files (HD-06) into the first
  declaring file.
- `main.dart`, `js_interop/main.dart`, `probe.js` and `main.expected` are the
  runtime probe: the merged types construct, carry the members of both halves
  and dispatch to the JavaScript keys they bind.

# HG-12 fixtures: names, exports, merged types and heritage

Hand-written inputs for the closing audit's `CL5-001` to `CL5-004`, `CL5-006` to `CL5-008` (brief HG-12).

- `a.d.ts` and `b.d.ts` declare. `over-star` re-exports overloads under a new name beside an `export *` that has the
  names they would take, and lists a name (`on`) the star has too; `two-stars` gets overloads from one star and such a
  name from the other; `unrenamed` lists overloads beside the constant their first number would take; `alias` has the
  names as aliases in one file.
- `ns-default` and `ns-equals` export a namespace that has no declaration of its own, and one inside it.
- `object-names.d.ts`: `toString()` from one supertype and a member called `JS$toString` from another.
- `merge.d.ts`: halves TypeScript merges, whose optional property is written differently.
- `heritage.d.ts` (`package:js`): an interface that fits the class body above, below a member that was renamed.

`main.dart` and `js_interop/main.dart` read every name; `probe.js` is the JavaScript, with a decoy wherever a wrong
binding would otherwise pass. The Dart gates compile and run them (`pnpm test:dart`); the unit tests are in
`test/decl/hg12.test.ts`.

# HG-9 fixtures: names, exports and merged types

Hand-written inputs for audit 04's `RC2-001` to `RC2-007`, `RC2-018` and `VFY-003` (brief HG-9). Each shape either
failed to compile or bound something the runtime does not have before the fix.

- `a.d.ts` declares; `b.d.ts` declares the same names differently. The other barrels re-export them every way typings
  can: `named` (`export { … } from`), `renamed` (`as`), `default-overloads` and `default-dual` (`export default X` of
  overloads, and of a type beside a value), `explicit` and `explicit-one-star` (a list over `export *`).
- `types.d.ts`: a literal overload name equal to the type's own name, a member named like the only name its class is
  exported under, and Dart names two supertypes give to different JavaScript keys.
- `merge.d.ts`: classes and interfaces of one name that TypeScript merges though the two halves are written differently.
- `root/lib.d.ts`: a class exported by name and as default, generated with `--js-root MyLib --root-is-default`.

`main.dart` and `js_interop/main.dart` read every name through a barrel; `probe.js` is the JavaScript, with a decoy
wherever a wrong binding would otherwise pass. The Dart gates compile and run them (`pnpm test:dart`);
`test/decl/names-exports-merge.test.ts` holds the unit tests.

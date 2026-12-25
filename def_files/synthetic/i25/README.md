# I-25 fixtures: a public name belongs to the public declaration

Hand-written inputs for D-67 (brief I-25). maplibre-gl is the pattern.

- `shapes.d.ts` and `point.d.ts` declare what `index.d.ts` exports with two stars. `Point` and `Size` are a class and a
  function of one name; `Size` has overloads, `Point` a namespace.
- `index.d.ts` has private declarations of the exported names. `Point2D` and `Corner` are identical to the exported ones
  and are not written; `Options`, `Shape`, `Mode` and `limit` become `Name$private`. A namespace's member (`Inner.Shape`)
  and a helper type (`StringOrNum`) give way too.

`main.dart` and `js_interop/main.dart` import `index.dart` alone and use every name; `probe.js` is the JavaScript. The
Dart gates compile and run them (`pnpm test:dart`); the unit tests are in `test/decl/i25.test.ts`.

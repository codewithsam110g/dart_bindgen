# I-04 fixtures: a member with an initializer keeps its type

A declaration written with an initializer instead of a type annotation
(`readonly canBundle = true;`, `declare const LIMIT = 10;`, `readonly kind = Kind.A;`)
lost its type: the parser recorded `any`, so `package:js` wrote a bare `dynamic` and
`dart:js_interop` wrote `JSAny?` — the D-10 violation `I-04` fixes. Each now gets the
type the TypeScript checker gives it, lowered through the same shapes a written type gets.

`probe.d.ts` carries one shape per declaration kind the I04-2 enumeration found
(instance and static properties, `declare const` exported and not, and a member
overriding a supertype's `boolean` member — pixi.js's `INVALID_IMPLEMENTATION_OVERRIDE`
case), plus a property with neither annotation nor initializer, which stays as it is.
The set is a fixture set of both Dart gates (`pnpm test:dart`).

`test/decl/inferred-types.test.ts` pins the emitted types in both targets and the IR
shapes; the `let`/`var` and parameter-default sites are TypeScript errors in a declaration
file (TS1039, TS2371) but the pipeline parses them anyway, and are pinned there too.
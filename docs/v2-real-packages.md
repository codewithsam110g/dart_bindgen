# Real packages, both output formats

The Dart gates check fixture sets written for the purpose. This run checks what
users will feed the generator: 26 widely used npm packages, each generated in
both output formats, analyzed with `dart analyze`, and compiled under dart2js
with a program that imports every generated library. dart2js checks the static
rules of `dart:js_interop`, which `dart analyze` leaves out.

Both outputs were run on 2026-12-20 with Dart SDK 3.13.5 for `2.0.0`
(D-44, D-48); the I-09 round ran them through a symlinked path and through the
real paths (byte-identical for all 26), and through a pnpm install. The
instrument is `tools/realPackages.ts` (`pnpm real-packages`); its header says
how to run it.
It counts the generator's `EMIT_ERROR` diagnostics and `// ERROR emitting`
markers per package, because a declaration whose emission threw is missing from
the output and its uses then read as undefined names: an analyzer count can go
up when emission breaks.

## Result

| Output | Packages that compile under dart2js | Analyzer errors | Generator errors |
|---|---|---|---|
| `js_interop` | **26 of 26** | **0** | 0 |
| `package:js` | **26 of 26** | **0** | 0 |

The generator never threw and never returned a generation error, in either
format, and `package:js` output has no `EMIT_ERROR`. It wrote 2,439 libraries
in `package:js` output and 2,432 in `js_interop` output.

| Package | Version | Libraries (`package:js` / `js_interop`) | `package:js` errors | `package:js` dart2js | `js_interop` errors | `js_interop` dart2js |
|---|---|---|---|---|---|---|
| h3-js | 4.5.0 | 1 / 1 | 0 | ok | 0 | ok |
| @types/leaflet | 1.9.23 | 3 / 3 | 0 | ok | 0 | ok |
| @types/three | 0.187.0 | 418 / 417 | 0 | ok | 0 | ok |
| chart.js | 4.6.3 | 88 / 87 | 0 | ok | 0 | ok |
| @types/d3 | 7.4.3 | 33 / 33 | 0 | ok | 0 | ok |
| maplibre-gl | 6.22.0 | 9 / 9 | 0 | ok | 0 | ok |
| pixi.js | 8.23.0 | 705 / 704 | 0 | ok | 0 | ok |
| @types/google.maps | 3.67.1 | 1 / 1 | 0 | ok | 0 | ok |
| monaco-editor | 0.58.0 | 1 / 1 | 0 | ok | 0 | ok |
| konva | 10.14.0 | 35 / 34 | 0 | ok | 0 | ok |
| phaser | 4.3.0 | 2 / 2 | 0 | ok | 0 | ok |
| pdfjs-dist | 6.5.438 | 56 / 56 | 0 | ok | 0 | ok |
| @types/lodash | 4.17.28 | 4 / 4 | 0 | ok | 0 | ok |
| rxjs | 7.8.2 | 190 / 190 | 0 | ok | 0 | ok |
| dayjs | 1.11.23 | 4 / 4 | 0 | ok | 0 | ok |
| socket.io-client | 4.8.4 | 25 / 25 | 0 | ok | 0 | ok |
| hls.js | 1.7.5 | 1 / 1 | 0 | ok | 0 | ok |
| marked | 18.4.1 | 1 / 1 | 0 | ok | 0 | ok |
| highlight.js | 11.12.0 | 1 / 1 | 0 | ok | 0 | ok |
| @types/jquery | 4.0.1 | 5 / 5 | 0 | ok | 0 | ok |
| ol | 10.11.0 | 176 / 175 | 0 | ok | 0 | ok |
| @types/howler | 2.2.13 | 1 / 1 | 0 | ok | 0 | ok |
| @types/matter-js | 0.20.2 | 1 / 1 | 0 | ok | 0 | ok |
| @codemirror/view | 6.44.3 | 4 / 3 | 0 | ok | 0 | ok |
| tone | 15.1.22 | 673 / 672 | 0 | ok | 0 | ok |
| cesium | 1.148.1 | 1 / 1 | 0 | ok | 0 | ok |

Entry points: the `types` file of each package, or `index.d.ts` for the
`@types` packages; `ol` adds `Map`, `View`, `layer/Tile` and `source/OSM`;
`--js-root` is the global the package's script build defines where its typings
are modules (listed in `tools/realPackages.ts`). `--root-is-default` (EXP, I-16)
is set for `hls.js` and `konva`: their script builds put the default export on
the global itself (`window.Hls` is the Hls class, `window.Konva` the Konva
object), so `export default X` binds the root, not `<root>.default`.

The library counts are from the HG-11 run (2026-12-25). The other figures are from the I-09 run (2026-12-20, Dart SDK 3.13.5), taken both
through a symlinked path (`/tmp` on macOS) and through the real paths: the two
runs are byte-identical for all 26 packages in both outputs, and a pnpm install
of the same versions (`--ignore-scripts`) compiles 26 of 26 in both outputs.
phaser writes 2 libraries in each output; read through the symlink before I-09
it wrote 3, with every member of its interfaces doubled, and its `js_interop`
output had 72 analyzer errors in `1.1.1` (I-08 fixed that, D-50). A pnpm
install puts packages behind symlinks and used to hit I-09; it does not now.

## EXP re-run (I-16 to I-19, 2026-12-20)

The EXP brief re-ran the 26 packages after its fixes (Dart SDK 3.13.5, same
pinned packages): **26 of 26 compile in both outputs, 0 analyzer errors, 0
`EMIT_ERROR`**, with `hls.js` and `konva` generated with `--root-is-default`.
Eleven generated libraries changed, in both outputs alike, each a fix the brief
names:

| Library | File | Why it changed |
|---|---|---|
| chart.js | `types.dart` (the entry) | the explicit re-exports are no longer hidden by the stars: the entry exports the 32 names its typings re-export explicitly (I-17) |
| chart.js | `core/index.dart`, `helpers/index.dart` | a public-name alias of a declaration no input routes binds the name its export list gives: `Chart.Interaction`, `Chart.layouts`, `Chart.registry` (the UMD build has them), `Chart.easingEffects` — not `Chart._default` / `Chart.effects`, which it does not (I-17) |
| hls.js | `hls.dart` | `--root-is-default`: the Hls class binds `Hls`, not `Hls.default` (I-16). Without the option the output is byte-identical to the run above |
| konva | `index.dart` (new), `_FullInternals.dart` | the entry library is written and re-exports `Konva` (I-18); with `--root-is-default` the const binds `Konva` (I-16). Without the option only `index.dart` is new |
| @types/jquery | `index.dart` (new) | `export = jQuery` resolves to the global declaration; the entry library is written and re-exports `jQuery` (I-19) |
| ol | `source.dart` | the same alias class as chart.js's: the four loader aliases (`createArcGISRestLoader`, `createMapGuideLoader`, `createStaticLoader`, `createWMSLoader`) bind the name their export list gives, not the declaring function's own name. ol is ESM-only and the root is a convention, so no runtime checks either path; the compile result is unchanged |
| @types/three | `src/nodes/Nodes.dart`, `src/nodes/accessors/ModelNode.dart` | the same alias class: the `ModelNode` alias binds `THREE.ModelNode`, not `THREE.Object3DNode` (the default `ModelNode.js` exports is `Object3DNode`). `ModelNode.dart` also re-exports its default's declaration (`export 'Object3DNode.dart' show JS$Object3DNode;`, I-18's rule for a default of an imported name). No runtime checks either path (the nodes are not in the entry's export graph); the compile result is unchanged |

Library counts: konva 34 / 33 → 35 / 34 and @types/jquery 4 / 4 → 5 / 5 (both
outputs); every other package writes the same number of libraries. The four
libraries the brief names run in headless Chrome against their real browser
builds after the fix (hls.js `Hls.isSupported()`, chart.js `Chart.version`,
konva `Konva.version`, jQuery `jQuery.fn.jquery`); before it each failed — at
dart2js for chart.js, konva and jQuery (the entry library hid the name or was
never written) and at runtime for hls.js (`Hls.default` is undefined).

## What the run changed in the `js_interop` output

The first run compiled 14 of 26 packages in `js_interop` output. Each failure
was a TypeScript shape that `dart:js_interop` rejects; each fix is decision
D-35, pinned in `test/jsinterop-backend.test.ts` and analyzed, compiled and run
in the Dart gate (`def_files/synthetic/jsinterop/realworld`, with a runtime
probe).

| Shape (first seen in) | Dart's rule | What the output does now |
|---|---|---|
| A type argument TypeScript accepts structurally for a named bound (chart.js, ol, maplibre, konva, socket.io, tone, codemirror, monaco, pixi) | type arguments must be nominal subtypes of the bound | every bound is `JSAny?`, the TypeScript bound in a comment |
| An interface extending `Partial` of a class that implements it; a global interface extending the module class of its own name (pixi, three, howler) | an extension type cannot implement itself | the supertype that closes the loop is left out (`HERITAGE_CYCLE`) |
| Read-only members whose supertypes have setters of other types; two supertypes with their own declarations of one setter (pixi, tone) | a getter hides inherited getters only; inherited setters must agree and take the getter's type | the type declares the setter too, with the getter's type, or restates the setter with the getter |
| A DOM event subclass whose project supertype already is a DOM event and redeclares DOM members (pixi's federated events) | members from two supertypes must be one declaration | the second `package:web` supertype is left out (`HERITAGE_OVERLAP`) |
| One generic interface reached with two sets of type arguments (pixi) | a type cannot implement `I<A>` and `I<B>` | the later supertype is left out (`HERITAGE_GENERIC_CONFLICT`) |
| An import prefix named like a member or parameter (konva's `node`, socket.io's `socket`) or a built-in identifier (ol's `static`) | a local name shadows a prefix; built-in identifiers cannot be prefixes | prefixes avoid every name the library's code uses and every built-in identifier |
| A call signature over a union typedef or returning `Event & T` (d3, jquery) | `.toJS` / `.toDart` exist on Dart primitives only | only Dart primitives, and typedefs of them, are converted |

Those fixes changed no `package:js` output; `package:js` output got its own, below.

## What is left in the `js_interop` output

No errors. In the 2026-12-12 baseline run, three kinds of warning and info appeared from the declarations themselves:

- `UNUSED_ELEMENT` (4) and `UNUSED_ELEMENT_PARAMETER` (1), in chart.js:
  exported overloaded functions whose TypeScript names start with `_` were emitted as Dart-private names; subsequent `js_interop` fixes (D-34) rename overloaded leading-underscore exports to `$name_1`, `$name_2` public names so they are callable from other libraries (an un-overloaded one is `JS$_name`, HD-30).
- `DOC_DIRECTIVE_UNKNOWN` (maplibre, 16): the TypeScript doc tag
  `{@inheritDoc}` was copied into the doc comment, where Dart reads it as a doc
  directive; `js_interop` now strips `{@inheritDoc}` tags from emitted doc comments (D-34).

The generator's own diagnostics, for declarations it could not bind
faithfully, in `js_interop` output: `EXPORT_ROUTE_MISSING` 599, `HERITAGE_DROPPED` 573,
`CONSTRUCT_SIGNATURE_UNSUPPORTED` 91, `HERITAGE_CYCLE` 36,
`NAMESPACE_REEXPORT_NOT_FORWARDED` 9, `HERITAGE_OVERLAP` 3,
`PUBLIC_NAME_UNAVAILABLE` 3, `HERITAGE_GENERIC_CONFLICT` 2,
`EXPORT_PATH_CONFLICT` 2, `ANONYMOUS_DEFAULT_NOT_BOUND` 1 and
`AMBIENT_MODULE_UNROOTED` 1. The `package:js` output reports the same export
codes and has its own heritage codes, listed in its section below.

## The `package:js` output on these packages

At `1.1.1`, 17 of the 26 packages did not compile in `package:js` output
(9 compiled, 1,617 analyzer errors on Dart 3.13.5). Since D-44 and D-48 all 26
compile under dart2js with no analyzer error, and the 9 that compiled before
are byte-identical to what they were. Every error was a Dart class rule that
extension types do not have and the frozen output never met; there were 13
causes behind 21 error codes. Each is now a rule (D-48), pinned by a fixture
in `def_files/synthetic/pjs/` that failed `dart analyze` before its fix.

| Shape (first seen in) | Dart's rule | What the output does now | Errors before |
|---|---|---|---|
| A member emitted into the class's extension (renamed `JS$_x`, an overload's `m_1`) that a supertype also declares (tone, maplibre, pixi, konva) | `covariant` is not allowed in an extension, and extension members override nothing | the extension member takes no `covariant`, and none of its types is widened to a parent's (rule 3) | 333 |
| A name that is a method in one supertype or the type and a property, getter or setter in another (pixi, maplibre, hls, rxjs, tone) | one member kind per name along an inheritance path | the supertype that brings the other kind is left out (`HERITAGE_KIND_CONFLICT`); the `extends` class cannot be, so the type's own member is renamed `JS$name` (`MEMBER_KIND_CONFLICT`); the override chain compares methods with methods and properties with properties, so a method no longer takes a property's function type as its return type (`I-05`) (rule 1) | about 690 |
| A type that reaches itself (through `Partial`, a merged global interface), implements one generic type with two sets of type arguments, or is extended and implemented by the same class (three, pixi, howler) | no self-inheritance; one instantiation per generic interface; a class is in one clause | the supertype is left out (`HERITAGE_CYCLE`, `HERITAGE_GENERIC_CONFLICT`, `HERITAGE_DUPLICATE`); an `Array` supertype is left out of a concrete class and of a type that declares one of `List`'s members (rule 2) | 51 |
| An override with fewer parameters than a parent's emitted form, or a rest parameter (phaser, maplibre, tone, pixi) | an override accepts every positional parameter of what it overrides and requires no more | the override takes every position of every overridden form, a rest parameter counting as its expansion, and requires the fewest any requires (rule 4) | about 100 |
| A class that provides a shape's members with a required writable member where the shape's is optional (pixi, phaser) | a setter parameter must accept what the overridden setter does | the class keeps the edge (`E-43`) with a `covariant` setter; where the setter belongs to a superclass that cannot carry it the edge is left out (`HERITAGE_SHAPE_DROPPED`, 5 on these packages) (rule 5) | about 150 |
| A type argument TypeScript accepts structurally, or that is `any` or a union, for a bounded parameter; a supertype written as an alias (tone, konva, ol, socket.io, maplibre, pixi, chart.js) | type arguments must be nominal subtypes of the bound | an alias heritage is the class it names; an argument Dart cannot prove is within the bound is the bound, with the TypeScript in a comment (`BOUND_WIDENED`, 119); an enum bound is a comment; a raw clause is checked against its bounds, not TypeScript's defaults (rule 6) | 145 |
| A minted `dynamic` typedef used by another library (a default type argument, an override's padded parameter) (ol, pixi, three) | a name must be declared or imported | the library that wrote it declares it, and every other library imports it (rule 8) | 67 |
| An import prefix named `static` or like a member or parameter where it is used (ol, konva, socket.io) | a built-in identifier is not a prefix; a local declaration shadows one | prefixes avoid both; prefixes that compiled keep their names (rule 7) | 7 |
| An overload's `m_1` where a supertype requires `m`; a nearer read-only member over a farther writable one; a getter below its setter; a member a superclass types `dynamic`; supertypes whose members Dart cannot unify (rxjs, maplibre, hls, pixi, three) | a class implements every member its supertypes require, with types that fit | the class restates what is missing under the name required, with a partner setter of the getter's type, with the supertype's type; a supertype whose member cannot be unified is left out (`HERITAGE_MEMBER_CONFLICT`) (rule 9) | about 70 |
| An instance member named `dynamic` (pixi) | the member's name answers for the type `dynamic` in the class body | `JS$dynamic` (rule 10) | 1 |

Where the output gives a member a type other than the one TypeScript declared
(on these packages 129 times: 13 members, 116 parameters made optional), a doc
comment says what was declared and which overridden member decided otherwise.
A correction the override chain already made before `2.0.0` is unchanged output
and has no comment.

monaco-editor needed a root: its typings declare `Position`, `Range` and
`Selection` globally, and dart2js refuses a non-static interop class bound to
the name of a native one (`NATIVE_NAME_CONFLICT`, the documented `--js-root`
limitation), so the instrument gives it `--js-root monaco` for `package:js`
output only.

What is left in the `package:js` output on these packages: 273 infos
(`DEPRECATED_MEMBER_USE`, `dart:html`) and 16 `DOC_DIRECTIVE_UNKNOWN` (maplibre's
`{@inheritDoc}`). chart.js's underscore-named overloads, which were 5 unused
private elements, are public since `HG-9` (HD-30). The generator's diagnostics on the 26 packages:
`EXPORT_ROUTE_MISSING` 601, `HERITAGE_DROPPED` 568 (638 at `1.1.1`: a heritage
written as an alias is now resolved), `HERITAGE_KIND_CONFLICT` 133,
`BOUND_WIDENED` 123, `CONSTRUCT_SIGNATURE_UNSUPPORTED` 95, `HERITAGE_CYCLE` 36,
`HERITAGE_MEMBER_CONFLICT` 17, `HERITAGE_DUPLICATE` 15, `NAMESPACE_REEXPORT_NOT_FORWARDED` 9,
`HERITAGE_SHAPE_DROPPED` 5, `PUBLIC_NAME_UNAVAILABLE` 3, `EXPORT_PATH_CONFLICT` 2,
`ANONYMOUS_DEFAULT_NOT_BOUND` 1, `MEMBER_KIND_CONFLICT` 1, `AMBIENT_MODULE_UNROOTED` 1.
A supertype left out keeps every member name and signature a caller uses but is
no longer a type the value can be assigned to (`RS-29`).

## Reproducing

```sh
mkdir real && cd real && npm init -y
npm install --ignore-scripts h3-js @types/leaflet @types/three chart.js @types/d3 maplibre-gl pixi.js \
  @types/google.maps monaco-editor konva phaser pdfjs-dist @types/lodash rxjs dayjs socket.io-client \
  hls.js marked highlight.js @types/jquery ol @types/howler @types/matter-js @codemirror/view tone cesium
cd ../dart_bindgen
pnpm real-packages --modules ../real/node_modules --out ../real-output
```

Versions move; the table above is for the versions it names.

/**
 * The fixture sets of the Dart gates (`pnpm test:dart`): each set is one
 * Transpiler run into its own directory of the generated package.
 */
import fg from "fast-glob";

export const FIXTURE_SETS: Record<string, string[]> = {
  h3: ["def_files/h3/h3.d.ts"],
  leaflet: ["def_files/leaflet/leaflet.d.ts", "def_files/leaflet/geojson.d.ts"],
  s5: fg.sync("def_files/synthetic/s5_emitter/*.d.ts").sort(),
  synthetic: ["def_files/synthetic/probe.d.ts", "def_files/synthetic/s3-complete.d.ts"],
  legacy: fg.sync("def_files/legacy_tests/*.d.ts").sort(),
  three: ["def_files/three/src/Three.Core.d.ts"],
  runtime: ["def_files/synthetic/runtime/probe.d.ts"],
  // Module and export identity (HD-17 to HD-20); see def_files/synthetic/exports/README.md.
  exports: [
    "def_files/synthetic/exports/rooted/entry.d.ts",
    "def_files/synthetic/exports/rooted/callable.d.ts",
  ],
  barrels: ["chain", "rename", "import", "namespace"].map(
    (name) => `def_files/synthetic/exports/barrels/${name}.d.ts`,
  ),
  ambient: ["def_files/synthetic/exports/ambient/ambient.d.ts"],
  ambient_rooted: ["def_files/synthetic/exports/ambient/ambient.d.ts"],
  // Global declarations merged across files (HD-06) and browser type augmentation (HD-22);
  // see def_files/synthetic/globals/README.md.
  globals_merge: ["part1", "part2", "part3"].map((name) => `def_files/synthetic/globals/merge/${name}.d.ts`),
  globals_augment: ["a_window", "b_more"].map((name) => `def_files/synthetic/globals/augment/${name}.d.ts`),
  // Augmentations of core-mapped lib types, a lib type's interface and value in one file, and
  // identical global redeclarations (HD-23, HD-06).
  globals_core: ["a_core", "b_use"].map((name) => `def_files/synthetic/globals/core/${name}.d.ts`),
  globals_companion: ["def_files/synthetic/globals/companion/window.d.ts"],
  globals_redeclared: ["one", "two"].map((name) => `def_files/synthetic/globals/redeclared/${name}.d.ts`),
  // An interface and its constructor-shaped value in different files, in both orders (HD-06).
  globals_split: ["a_counter", "b_counter", "c_window", "d_window"].map(
    (name) => `def_files/synthetic/globals/split/${name}.d.ts`,
  ),
  // The JavaScript Date as a generated JSDate (HD-24): two libraries sharing one (run under dart2js
  // below), a library whose own names are JSDate's, and Date augmentation across files; see
  // def_files/synthetic/dates/README.md.
  runtime_shared: ["first", "second"].map((name) => `def_files/synthetic/runtime/shared/${name}.d.ts`),
  dates_inline: ["def_files/synthetic/dates/inline/collide.d.ts"],
  dates_shared: ["a", "b", "c"].map((name) => `def_files/synthetic/dates/shared/${name}.d.ts`),
  dates_augment: ["one", "two"].map((name) => `def_files/synthetic/dates/augment/${name}.d.ts`),
  // Classes TypeScript cannot construct, and a subclass in another library (CA-16); see
  // def_files/synthetic/construction/README.md.
  construction: ["base", "sub"].map((name) => `def_files/synthetic/construction/${name}.d.ts`),
  // Generic type environments (DAR-009, DAR-010, DAR-011, DAR-021, CA-26): the findings' triggers and
  // the variants of the site classes, nullable function aliases and generic construct signatures (HD-25), with
  // consumer files; see def_files/synthetic/generics/README.md.
  generics: ["triggers", "defaults", "inherit", "nullable", "literals", "thisgeneric", "names", "constructors", "constructors_sub"].map(
    (name) => `def_files/synthetic/generics/${name}.d.ts`,
  ),
  generics_augment: ["def_files/synthetic/generics/augment/augment.d.ts"],
  // Name allocation (HG-6): every collision class, two libraries both named `index`, and a runtime probe;
  // see def_files/synthetic/names/README.md.
  names: [
    ...["members", "params", "heritage", "aliases", "anon"].map((name) => `def_files/synthetic/names/${name}.d.ts`),
    ...["one", "two"].map((name) => `def_files/synthetic/names/libname/${name}/index.d.ts`),
  ],
  // The root causes of the package:js output on real packages (D-48, PJS): one small input per cause, each shown
  // failing `dart analyze` before its fix; see def_files/synthetic/pjs/README.md.
  pjs: [
    "covariant",
    "kinds",
    "heritage",
    "overrides",
    "shapes",
    "bounds",
    "required",
    "names",
  ].map((name) => `def_files/synthetic/pjs/${name}.d.ts`),
  pjs_calls: ["def_files/synthetic/pjs/calls.d.ts"],
  pjs_prefixes: ["main", "node", "static"].map((name) => `def_files/synthetic/pjs/prefixes/${name}.d.ts`),
  pjs_leak: ["a", "b"].map((name) => `def_files/synthetic/pjs/leak/${name}.d.ts`),
  pjs_runtime: ["def_files/synthetic/pjs/runtime/probe.d.ts"],
  // I-04: a declaration written with an initializer instead of a type annotation keeps the
  // checker's type instead of a bare dynamic; see def_files/synthetic/i04/README.md.
  i04: ["def_files/synthetic/i04/probe.d.ts"],
  // Overloads named by their distinguishing literal (RS-32): every shape the OVL policy
  // keys, converts, or falls back on, in both targets; see def_files/synthetic/ovl/overloads.d.ts.
  ovl: ["def_files/synthetic/ovl/overloads.d.ts"],
  // EXP (I-16 to I-19): defaults under a root, explicit re-exports against stars,
  // barrels whose only export is a default, and `export =` of a global declaration;
  // see def_files/synthetic/exports/exp/README.md. `shared-default.d.ts` is
  // deliberately not an input: like konva's `_FullInternals`, the imported
  // default's declaration is a dependency, reached only through the default.
  exp_defaults: [
    "class-default",
    "function-default",
    "import-default",
    "ns-default",
    "renamed-default",
  ].map((name) => `def_files/synthetic/exports/exp/${name}.d.ts`),
  exp_stars: [
    "stars-a",
    "stars-b",
    "stars-entry",
    "stars-plain",
    "star-types-a",
    "star-types-b",
    "star-types-entry",
  ].map((name) => `def_files/synthetic/exports/exp/${name}.d.ts`),
  exp_barrel: [
    "barrel-full",
    "barrel-index",
    "gref-decl",
    "gref-index",
    "gref-merged",
    "gref-merged-index",
    "unresolved-default",
  ].map((name) => `def_files/synthetic/exports/exp/${name}.d.ts`),
  exp_alias: [
    "alias-thing",
    "alias-core",
    "alias-pub",
    "alias-entry",
  ].map((name) => `def_files/synthetic/exports/exp/${name}.d.ts`),
  // I-20: an interface merged with a class is one Dart type; the shapes that were two
  // types before the fix, in a module and across two script files; see def_files/synthetic/i20/README.md.
  i20: ["merge", "globals_a", "globals_b"].map((name) => `def_files/synthetic/i20/${name}.d.ts`),
  // HG-9: every way typings export a name, read through barrels; literal and inherited names; what TypeScript
  // merges; and a class that is both a named and the default export of a rooted script build; see
  // def_files/synthetic/hg9/README.md.
  hg9: ["a", "b", "named", "renamed", "default-overloads", "default-dual", "explicit", "explicit-one-star", "types", "merge"].map(
    (name) => `def_files/synthetic/hg9/${name}.d.ts`,
  ),
  hg9_root: ["def_files/synthetic/hg9/root/lib.d.ts"],
  // HG-10 (RC2-010, 011, 012, 015, 016): the package:js class rules down a whole chain, type arguments against
  // bounds, a class cycle and a barrel's own notes; see def_files/synthetic/hg10/README.md.
  hg10: ["overrides", "arguments", "kinds", "cycle"].map((name) => `def_files/synthetic/hg10/${name}.d.ts`),
  hg10_barrel: ["a", "index"].map((name) => `def_files/synthetic/hg10/barrel/${name}.d.ts`),
  // HG-12 (CL5-001 to 004, 006 to 008): made-up names beside exported ones, exported namespaces, `toString` beside
  // `JS$toString`, halves that merge, and heritage below a renamed member; see def_files/synthetic/hg12/README.md.
  hg12: ["a", "b", "over-star", "two-stars", "unrenamed", "alias", "ns", "ns-default", "ns-equals", "object-names", "merge", "heritage"].map(
    (name) => `def_files/synthetic/hg12/${name}.d.ts`,
  ),
  // I-25 (D-67): private declarations of exported names; see def_files/synthetic/i25/README.md.
  i25: ["index", "shapes", "point"].map((name) => `def_files/synthetic/i25/${name}.d.ts`),
};

/**
 * Sets only the `package:js` gate runs: their input has a shape `dart:js_interop` output is rejected for. None
 * since D-50 (I-08) made `pjs_calls` compile in `dart:js_interop` output too.
 */
export const PACKAGE_JS_ONLY: ReadonlySet<string> = new Set();

/** `--js-root` per set: three's typings are ES modules; its browser global is THREE. */
export const JS_ROOTS: Record<string, string> = { three: "THREE", exports: "Root", ambient_rooted: "PKG", exp_defaults: "Root", exp_alias: "Root", hg9_root: "MyLib" };

/** `--root-is-default` per set: the root's value is the default export itself (I-16). */
export const ROOT_IS_DEFAULTS: Record<string, boolean> = { exp_defaults: true, hg9_root: true };

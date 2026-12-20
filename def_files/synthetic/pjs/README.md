# PJS fixtures: the root causes of `package:js` output on real packages

One small input per root cause of the 1,617 analyzer errors `package:js` output had on 26 real npm packages
(`docs/v2-real-packages.md`), written so that each fails `dart analyze` without its fix and passes with it
(D-48, brief PJS). They are fixture sets of the Dart gate (`pnpm test:dart`: `pjs`, `pjs_calls` (`package:js` only), `pjs_prefixes`, `pjs_leak`,
`pjs_runtime`), analyzed for both output formats, and `runtime/` is compiled with dart2js and run.

| File | D-48 rule | Without the fix |
|---|---|---|
| `covariant.d.ts` | 3, no `covariant` in an extension | `INVALID_USE_OF_COVARIANT_IN_EXTENSION` |
| `kinds.d.ts` | 1, one member kind per name; `I-05` | `CONFLICTING_METHOD_AND_FIELD`, `CONFLICTING_FIELD_AND_METHOD`, `DUPLICATE_DEFINITION`, `INVALID_OVERRIDE` |
| `heritage.d.ts` | 2, heritage Dart forbids | `RECURSIVE_INTERFACE_INHERITANCE`, `CONFLICTING_GENERIC_INTERFACES`, `IMPLEMENTS_SUPER_CLASS`, `INVALID_OVERRIDE` |
| `overrides.d.ts` | 4, override parameters | `INVALID_OVERRIDE` |
| `shapes.d.ts` | 5, structural-conformance edges | `INVALID_OVERRIDE`, `INVALID_IMPLEMENTATION_OVERRIDE` |
| `bounds.d.ts` | 6, bounds, aliases, raw clauses | `TYPE_ARGUMENT_NOT_MATCHING_BOUNDS`, `NOT_INSTANTIATED_BOUND`, `INVALID_OVERRIDE` |
| `prefixes/` | 7, import prefixes | `BUILT_IN_IDENTIFIER_IN_DECLARATION`, `PREFIX_SHADOWED_BY_LOCAL_DECLARATION` |
| `leak/` | 8, minted typedefs | `UNDEFINED_CLASS`, `NON_TYPE_AS_TYPE_ARGUMENT` |
| `required.d.ts` | 9, members a supertype requires | `NON_ABSTRACT_CLASS_INHERITS_ABSTRACT_MEMBER`, `GETTER_NOT_SUBTYPE_SETTER_TYPES`, `INVALID_IMPLEMENTATION_OVERRIDE`, `INCONSISTENT_INHERITANCE` |
| `calls.d.ts` | 9, signatures Dart cannot unify | `INCONSISTENT_INHERITANCE` |
| `names.d.ts` | 10, a member named `dynamic` | `UNDEFINED_CLASS` |
| `runtime/` | what the changes bind at run time | (dart2js run) |

A file may reproduce more than one code; the counts per code before the fix are in the brief's report, not here.
Where a fix leaves a supertype or an edge out, the output says so in a comment and the diagnostic names it
(`HERITAGE_KIND_CONFLICT`, `HERITAGE_CYCLE`, `HERITAGE_GENERIC_CONFLICT`, `HERITAGE_DUPLICATE`,
`HERITAGE_MEMBER_CONFLICT`, `HERITAGE_SHAPE_DROPPED`, `MEMBER_KIND_CONFLICT`, `BOUND_WIDENED`);
`test/decl/pjs.test.ts` asserts them.

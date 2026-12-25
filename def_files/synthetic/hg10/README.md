# HG-10 fixtures: `package:js` class rules down a whole chain

The inputs behind the audit's `RC2-010`, `RC2-011`, `RC2-012`, `RC2-015` and `RC2-016`, and the other sites of the same
mistakes. They are the Dart gate's `hg10` and `hg10_barrel` sets (`pnpm test:dart`), analyzed for both output formats;
`runtime/` is compiled with dart2js and run. `test/decl/hg10.test.ts` pins the text and the diagnostics.

| File | Finding | Without the fix |
|---|---|---|
| `overrides.d.ts` | `RC2-010`, bounds and number of type parameters of an override | `INVALID_OVERRIDE` |
| `arguments.d.ts` | `RC2-011`, type arguments against bounds | `TYPE_ARGUMENT_NOT_MATCHING_BOUNDS`; `Tree` was not emitted (`EMIT_ERROR`) |
| `kinds.d.ts` | `RC2-012`, member kinds and renames | `CONFLICTING_FIELD_AND_METHOD`, `CONFLICTING_METHOD_AND_FIELD`, members no Dart name reaches |
| `cycle.d.ts` | `RC2-015`, a class cycle | `RECURSIVE_INTERFACE_INHERITANCE` |
| `barrel/` | `RC2-016`, notes of a renamed re-export | output compiles; no diagnostic for the barrel |
| `runtime/` | what the names bind at run time | does not compile |

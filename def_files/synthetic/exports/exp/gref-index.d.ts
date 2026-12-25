// EXP-4 (I-19): `export = X` with `X` declared in a referenced file. The
// generator reported MODULE_EXPORT_UNRESOLVED and wrote no entry library while
// tsc accepts the typings; the name resolves the way the checker does — the
// module's scope, then the global one.
/// <reference path="gref-decl.d.ts" />
export = GlobalThing;

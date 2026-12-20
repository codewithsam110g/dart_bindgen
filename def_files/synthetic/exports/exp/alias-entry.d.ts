// EXP-2b (I-17, chart.js's `dist/types.d.ts` shape): two `export *` plus an
// explicit re-export that shadows the star's binding of the name. Under
// `--js-root Root`, the dependency's alias binds `Root.Interaction` — the name
// its export list gives — while the routeless declaration keeps `Root._default`
// and says so (HD-17, HD-21).
export * from "./alias-core";
export { Interaction } from "./alias-pub";
export * from "./alias-pub";

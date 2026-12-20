// Script file: the interface half of a global merged with a class declared in
// `globals_b.d.ts`. The global merge (HD-06) owns the symbol to this file, the
// first declaring file in the run's order, and the per-group merge then folds
// the class half into it.
interface GlobalBox { tag: string }

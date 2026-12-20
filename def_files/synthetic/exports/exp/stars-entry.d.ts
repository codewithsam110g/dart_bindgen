// EXP-2a (I-17, chart.js's shape): two `export *` plus an explicit re-export
// of the name they disagree on. TypeScript exports the explicit one; the entry
// library must too — it hides the name from the star that does not resolve to
// it, and exports it from the one that does.
export * from "./stars-a";
export { Thing } from "./stars-b";
export * from "./stars-b";

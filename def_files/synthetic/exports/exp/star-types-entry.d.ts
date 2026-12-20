// EXP-2a: `export type { … }` is an explicit re-export like any other.
export * from "./star-types-a";
export type { StarThing } from "./star-types-b";
export * from "./star-types-b";

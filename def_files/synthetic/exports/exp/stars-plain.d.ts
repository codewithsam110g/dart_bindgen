// EXP-2a: without an explicit re-export, a name two stars supply differently
// is exported by neither (the rule before the fix, kept).
export * from "./stars-a";
export * from "./stars-b";

// EXP-2b (I-17): the dependency's export list renames the default. The entry
// resolves the same public name to another declaration, so this one has no
// runtime route: its alias used to bind `Root._default`, a name no runtime
// has (the local name of a default-export pattern is a compiler artifact).
export { default as Interaction } from "./alias-thing";

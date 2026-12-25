// RC2-016: a renamed re-export is written again in the barrel, and what lowering its types finds is the barrel's to say.
export { make as create, made as value, Kept as Renamed, unchanged as same, make } from "./a";

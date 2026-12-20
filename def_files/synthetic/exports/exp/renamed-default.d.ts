// EXP-1: a renamed default is a route like any other name and the option does
// not touch it: `export { default as Renamed }` binds `Root.Renamed` with or
// without the option (HD-17's three.js shape).
export { default as Renamed } from "./class-default";

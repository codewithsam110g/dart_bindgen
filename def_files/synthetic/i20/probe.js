// JavaScript for the I-20 fixtures, loaded by `pnpm test:dart` before the
// dart2js output runs. One JS constructor per merged type, carrying the
// members of both declarations, so a read through the generated bindings
// proves the key each half binds.
globalThis.self = globalThis;

// merge/: Box is one constructor with the members of both declarations.
globalThis.Box = function Box() {
  this.tag = "box-tag";
  this.value = 42;
};
globalThis.Crate = function Crate() {
  this.tag = "crate-tag";
  this.value = 7;
  this.size = 3;
};
globalThis.Layer = function Layer() {
  this.label = "L";
  this.depth = 2;
};
globalThis.Holds = function Holds() {
  this.origin = "from-holds";
  this.tag2 = "tag2-holds";
  this.held = 5;
  this.note = "note";
};
globalThis.Counted = function Counted() {
  this.count = 0;
  this.total = 0;
};
globalThis.Counted.step = 2;

// globals/: one global constructor for the two script files' declarations.
globalThis.GlobalBox = function GlobalBox() {
  this.tag = "gtag";
  this.value = 9;
};

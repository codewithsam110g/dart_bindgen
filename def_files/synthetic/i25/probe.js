// The JavaScript the i25 libraries bind. No key here is a name Dart invented.
globalThis.self = globalThis;
globalThis.Point = function Point(x, y) {
  if (!new.target) return new globalThis.Point(x + 100, y);
  this.x = x;
  this.y = y;
};
globalThis.Point.prototype.clone = function () { return new globalThis.Point(this.x, this.y); };
globalThis.Point.origin = new globalThis.Point(0, 0);
globalThis.Point.unit = new globalThis.Point(1, 1);
globalThis.Size = function Size(value) {
  if (!new.target) return new globalThis.Size(typeof value === "string" ? value.length : value + 1);
  this.value = value;
};
globalThis.Shape = class Shape {
  static count = 7;
  constructor(value) { this.size = value; this.name = `shape ${value}`; }
};
globalThis.Image = class Image {
  static copy(from, to) { return `copy ${from.x},${from.y} to ${to.x},${to.y}`; }
  corner(at) { return `corner ${at.at.x},${at.at.y} ${at.label}`; }
};
globalThis.Marked = class Marked { constructor(x) { this.at = { x, y: x }; this.label = "marked"; } };
globalThis.paint = (options) => `paint ${options.color}`;
globalThis.draw = (shape) => `draw ${shape.name}`;
globalThis.speed = (mode) => `speed ${mode}`;
globalThis.text = (value) => `text ${value}`;
globalThis.limit = 5;
globalThis.Mode = { Fast: 1, Slow: "slow" };
globalThis.Inner = { use: (shape) => shape.inner * 2 };

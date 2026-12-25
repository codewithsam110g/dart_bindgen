// The JavaScript the hg9 libraries bind. No key here is a name Dart invented.
globalThis.self = globalThis;
globalThis.on = (event, value) => `on ${event} ${value}`;
globalThis._pick = (kind) => `pick ${kind}`;
globalThis._sum = (a, b) => (b === undefined ? a : a + b);
globalThis._helper = () => "helper";
globalThis.returned = () => "returned";
globalThis.emit = (kind, name) => `${kind} ${name}`;
globalThis.Base = class Base {
  id() { return "instance id"; }
};
globalThis.Meter = class Meter extends globalThis.Base {
  constructor(size) { super(); this["max-size"] = size; }
  static id() { return "static id"; }
};
globalThis.Dual = { kind: "dual" };
globalThis.Foo_bar = class Foo_bar { Foo(k) { return `Foo ${k}`; } };
globalThis.Hidden = class Hidden { Shown() { return "Shown()"; } };
globalThis.both = {
  on: (e) => `on ${e}`,
  on_click: () => "WRONG on_click",
  foo: (x) => `foo ${x}`,
  foo_1: () => "WRONG foo_1",
  "a-b": "a-b",
  "JS$a_b": "WRONG a_b",
};
globalThis.StaticAndInstance = class StaticAndInstance {
  static tag = 1;
  static count = 2;
  constructor() { this.tag = "tag"; this.count = 3; this.extra = "extra"; }
};
globalThis.Spelled = class Spelled {
  constructor() { this.x = 4; this.text = "text"; this.merged = "merged"; }
  describe() { return "described"; }
};
globalThis.Accessor = class Accessor {
  constructor() { this.stored = 5; this.label = "label"; }
  get size() { return this.stored; }
  set size(value) { this.stored = value; }
  get fixed() { return "fixed"; }
};

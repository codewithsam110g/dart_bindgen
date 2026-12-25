// The script build's global is the class itself; it has no property of its own name.
globalThis.self = globalThis;
globalThis.MyLib = class MyLib {
  constructor(name) { this.name = name; }
  static ping() { return "pong"; }
};

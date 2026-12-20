// Overloads named by their distinguishing literal (RS-32, the OVL brief).
// In `dart:js_interop` output an overload group whose first distinguishing
// parameter position holds a single string literal in at least two overloads
// names each literal-keyed overload `<name>_<key>` (`on` + `"collisionStart"`
// is `on_collisionStart`); every other overload keeps today's numbered name.
// `package:js` output is untouched (D-44, D-48 rule 11). Every shape here must
// stay Dart-legal in both targets; the names each shape must carry are pinned
// by the RS-32 block of test/jsinterop-backend.test.ts, and the Dart gate runs
// this set in both targets.

// 1. The event-style group (matter-js's `Events.on` shape, as instance
//    members): the two literals key their overloads; the `string` overload is
//    not literal-keyed and keeps its numbered name (`on_3`).
export declare class Emitter {
  constructor();
  on(name: "a", callback: () => void): void;
  on(name: "b", callback: () => void): void;
  on(name: string, callback: (name: string) => void): void;
}

// 2. Keys that need conversion: separators split the literal into lowerCamelCase.
export declare class Pointer {
  constructor();
  on(name: "mouse-down", callback: () => void): void;
  on(name: "pointer:up", callback: () => void): void;
}

// 3a. A collision inside the group: two literals that convert to one key, so
//     both overloads involved keep their numbered names.
export declare class Clashing {
  constructor();
  on(name: "foo-bar", callback: () => void): void;
  on(name: "fooBar", callback: () => void): void;
}

// 3b. A key that equals another member of the type: `on_x` is taken by the
//     plain member, so the `"x"` overload falls back and `"y"` keeps its key.
export declare class Taken {
  constructor();
  on_x(callback: () => void): void;
  on(name: "x", callback: () => void): void;
  on(name: "y", callback: () => void): void;
}

// 3c. A key that equals an inherited member of another JavaScript key:
//     `FireBase` declares the plain member `fire_key`, so the `"key"` overload
//     of `fire` falls back; `"other"` keeps its key.
export declare class FireBase {
  constructor();
  fire_key(callback: () => void): void;
}
export declare class FireSub extends FireBase {
  constructor();
  fire(name: "key", callback: () => void): void;
  fire(name: "other", callback: () => void): void;
}

// 4. The literal at the second parameter, on a static group (matter-js's
//    `Events.on` is static with the event name second): the first position
//    with literals in two or more overloads keys them.
export declare class Events {
  static on<C>(obj: object, name: "collisionStart", callback: C): C;
  static on<C>(obj: object, name: "collisionEnd", callback: C): C;
  static on(obj: object, name: string, callback: (name: string) => void): void;
}

// 5. A subclass that redeclares the group gets the same names as its
//    supertype, so the override and any D-50 restatement stay consistent.
export declare class DerivedEmitter extends Emitter {
  constructor();
  on(name: "a", callback: () => void): void;
  on(name: "b", callback: () => void): void;
  on(name: string, callback: (name: string) => void): void;
  extra(): void;
}

// 6. A top-level function group: same policy as methods.
export declare function emit(name: "a", callback: () => void): void;
export declare function emit(name: "b", callback: () => void): void;
export declare function emit(name: string, callback: (name: string) => void): void;

// 7. A union of literals does not key, and a position needs literals in two
//    or more overloads to key at all: `"u" | "v"` is one overload's union, so
//    neither overload is literal-keyed here.
export declare class Union {
  constructor();
  on(name: "u" | "v", callback: () => void): void;
  on(name: "u", callback: () => void): void;
}

// 7b. An overload without the keying position's parameter does not count
//     toward the two, so the group does not key.
export declare class Sparse {
  constructor();
  on(name: "x", callback: () => void): void;
  on(): void;
}

// 8. A literal resolved through a type aliases keys like the literal itself.
type ZoneName = "zonked";
export declare class Zones {
  constructor();
  on(name: ZoneName, callback: () => void): void;
  on(name: "calmed", callback: () => void): void;
}

// 9. Invalid keys fall back: empty, not an identifier after conversion, a
//    reserved word. `"valid"` keys; the other three keep numbered names.
export declare class Invalid {
  constructor();
  on(name: "", callback: () => void): void;
  on(name: "3d", callback: () => void): void;
  on(name: "class", callback: () => void): void;
  on(name: "valid", callback: () => void): void;
}

// 10. Constructors are not literal-keyed: their factories keep the overload
//     scheme (`Widget`, `Widget.overload2`), which is not the `<name>_<key>`
//     scheme the policy names.
export declare class Widget {
  constructor(name: "small");
  constructor(name: "large", scale: number);
}

// 11. D-50: two supertypes provide the same keyed names from different
//     declarations, so a type extending both restates them under those names.
export interface TickLeft {
  on(name: "tick", callback: () => void): void;
  on(name: "tock", callback: () => void): void;
}
export interface TickRight {
  on(name: "tick", callback: () => void): void;
  on(name: "tock", callback: () => void): void;
}
export interface Ticker extends TickLeft, TickRight {}

// 12. Call signatures: only the first is bound as `call` (D-34), so no
//     per-overload naming applies to them.
export interface Handler {
  (name: "handle", value: number): void;
  (value: number): void;
  close(): void;
}

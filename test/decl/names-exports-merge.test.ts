import { describe, expect, test } from "vitest";
import { OutputTarget } from "../../src/engine/emitter/targets";
import { TestProgram, TestProgramOptions, withTestProgram } from "../linker/test-program";

/**
 * HG-9: the names a library exports exist, are public, and bind what the
 * runtime has (audit 04's RC2-001 to RC2-007, RC2-018 and VFY-003). The Dart
 * gates run the same shapes with consumers: `def_files/synthetic/hg9/`.
 */

const TARGETS: OutputTarget[] = ["package:js", "js_interop"];

const render = (sources: Record<string, string>, options: TestProgramOptions): Promise<TestProgram> =>
  withTestProgram(sources, options, (program) => program);

/** The `export` directives of a library. */
const directives = (dart: string | undefined): string[] => (dart ?? "").split("\n").filter((line) => line.startsWith("export "));

const OVERLOADS = [
  'export declare function on(e: "click"): void;',
  'export declare function on(e: "hover"): void;',
  "export declare function on(e: number): void;",
].join("\n");

describe("one answer to which Dart names a declaration has (RC2-002, RC2-003, RC2-004)", () => {
  test("an explicit re-export shows the overload names each output writes", async () => {
    const sources = { "a.d.ts": OVERLOADS, "index.d.ts": 'export { on } from "./a";' };
    const js = await render(sources, { target: "js_interop" });
    expect(directives(js.dart.get("index.d.ts"))).toEqual(["export 'a.dart' show on_3, on_click, on_hover;"]);
    const legacy = await render(sources, { target: "package:js" });
    expect(directives(legacy.dart.get("index.d.ts"))).toEqual(["export 'a.dart' show on_1, on_2, on_3;"]);
  });

  test("a namespace's overloads are shown under the names written for them", async () => {
    const { dart } = await render(
      {
        "a.d.ts": 'export declare namespace NS { function go(k: "a"): void; function go(k: "b"): void }',
        "index.d.ts": 'export { NS } from "./a";',
      },
      { target: "js_interop" },
    );
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' show go_a, go_b;"]);
  });

  test("a renamed re-export of literal overloads takes literal names, in another library and in its own", async () => {
    const { dart } = await render(
      { "a.d.ts": `${OVERLOADS}\nexport { on as watch };`, "index.d.ts": 'export { on as listen, on as _on } from "./a";' },
      { target: "js_interop" },
    );
    const names = (text: string) => [...text.matchAll(/^external void ([\w$]+)\(/gm)].map((match) => match[1]);
    expect(names(dart.get("index.d.ts")!)).toEqual([
      "listen_click", "listen_hover", "listen_3", "JS$_on_click", "JS$_on_hover", "JS$_on_3",
    ]);
    expect(names(dart.get("a.d.ts")!)).toEqual(["on_click", "on_hover", "on_3", "watch_click", "watch_hover", "watch_3"]);
  });

  test("a renamed literal name another export takes falls back to its number, whichever comes first", async () => {
    for (const list of ["on as listen, other as listen_click", "other as listen_click, on as listen"]) {
      const { dart, diagnostics } = await render(
        { "a.d.ts": `${OVERLOADS}\nexport declare function other(): void;`, "index.d.ts": `export { ${list} } from "./a";` },
        { target: "js_interop" },
      );
      const index = dart.get("index.d.ts")!;
      expect(index).toContain("external void listen_1(String e);");
      expect(index).toContain("external void listen_hover(String e);");
      expect(index).toContain("external void listen_click();");
      expect(diagnostics).toEqual([]);
    }
  });

  test.each(TARGETS)("a default export re-exports every overload, and the type beside a value, %s", async (target) => {
    const { dart } = await render(
      {
        "a.d.ts": "declare function on(e: number): void;\ndeclare function on(e: string): void;\nexport default on;",
        "b.d.ts": "export interface Node2 { x: number }\nexport declare const Node2: Node2;",
        "on.d.ts": 'import on from "./a";\nexport default on;',
        "node.d.ts": 'import { Node2 } from "./b";\nexport default Node2;',
      },
      { target },
    );
    expect(directives(dart.get("on.d.ts"))).toEqual(["export 'a.dart' show on_1, on_2;"]);
    expect(directives(dart.get("node.d.ts"))).toEqual(["export 'b.dart' show JS$Node2, Node2;"]);
  });

  const HELPERS = (type: string) =>
    [`export declare function _helper(): ${type};`, `export declare function fn(e: ${type}): void;`, `export declare function fn(e: ${type}[]): void;`].join("\n");

  test.each(TARGETS)("an explicit re-export wins over stars under every name it has, %s", async (target) => {
    const { dart } = await render(
      {
        "a.d.ts": HELPERS("number"),
        "b.d.ts": `${HELPERS("string")}\nexport declare function fn(e: boolean): void;`,
        "two.d.ts": 'export * from "./a";\nexport * from "./b";\nexport { _helper, fn } from "./a";',
        "one.d.ts": 'export * from "./b";\nexport { _helper, fn } from "./a";',
        "none.d.ts": 'export * from "./a";\nexport * from "./b";',
      },
      { target },
    );
    // `fn` is one TypeScript name: b's third overload goes with the two it shares with a.
    const hidden = "export 'b.dart' hide JS$_helper, fn_1, fn_2, fn_3;";
    expect(directives(dart.get("two.d.ts"))).toEqual(["export 'a.dart';", hidden]);
    expect(directives(dart.get("one.d.ts"))).toEqual(["export 'a.dart' show JS$_helper, fn_1, fn_2;", hidden]);
    expect(directives(dart.get("none.d.ts"))[0]).toBe("export 'a.dart' hide JS$_helper, fn_1, fn_2;");
  });

  test.each(TARGETS)("a renamed re-export does not claim the declaration's own name, %s", async (target) => {
    const { dart } = await render(
      {
        "a.d.ts": "export declare const Thing: 1;",
        "b.d.ts": "export declare const Thing: 2;",
        "index.d.ts": 'export * from "./a";\nexport * from "./b";\nexport { Thing as Other } from "./a";',
      },
      { target },
    );
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' hide Thing;", "export 'b.dart' hide Thing;"]);
  });

  test("a class is re-exported with its extension and the statics bound beside it", async () => {
    const sources = {
      "a.d.ts": 'export declare class Base { id(): void }\nexport declare class Meter extends Base { "max-size": number; static id(): void }',
      "index.d.ts": 'export { Meter } from "./a";',
      "renamed.d.ts": 'export { Meter as Gauge } from "./a";',
    };
    const legacy = await render(sources, { target: "package:js" });
    expect(directives(legacy.dart.get("index.d.ts"))).toEqual(["export 'a.dart' show Meter, MeterExtension, Meter_id;"]);
    expect(directives(legacy.dart.get("renamed.d.ts"))).toEqual(["export 'a.dart' show MeterExtension, Meter_id;"]);
    const js = await render(sources, { target: "js_interop" });
    expect(directives(js.dart.get("index.d.ts"))).toEqual(["export 'a.dart' show Meter, Meter_id;"]);
  });

  test("a function that returns a function type is seen as a top-level name", async () => {
    const { dart } = await render(
      {
        "a.d.ts": "export declare function make(): (a: number) => string;",
        "b.d.ts": "export declare function make(): (a: string) => string;",
        "index.d.ts": 'export * from "./a";\nexport * from "./b";',
      },
      { target: "package:js" },
    );
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' hide make;", "export 'b.dart' hide make;"]);
  });
});

describe("--root-is-default binds the shortest route (RC2-001)", () => {
  test.each(TARGETS)("a class exported by name and as default is the root, %s", async (target) => {
    for (const source of [
      "export declare class MyLib { static ping(): void }\nexport default MyLib;",
      "declare class MyLib { static ping(): void }\nexport { MyLib, MyLib as default, MyLib as Alias };",
    ]) {
      const { dart } = await render({ "lib.d.ts": source }, { target, jsRoot: "MyLib", rootIsDefault: true });
      expect(dart.get("lib.d.ts")).toContain('@JS("MyLib")');
      expect(dart.get("lib.d.ts")).not.toMatch(/@JS\("MyLib\.MyLib"\)\n(?:class|extension type)/);
    }
  });

  test("a namespace's member reached through the default binds the root's member", async () => {
    const { dart } = await render(
      { "lib.d.ts": "export declare namespace Lib { const version: string }\nexport default Lib;" },
      { target: "js_interop", jsRoot: "Root", rootIsDefault: true },
    );
    expect(dart.get("lib.d.ts")).toContain('@JS("Root.version")');
  });

  test("without the option the named export is still the binding", async () => {
    const { dart } = await render(
      { "lib.d.ts": "export declare class MyLib { static ping(): void }\nexport default MyLib;" },
      { target: "js_interop", jsRoot: "Root" },
    );
    expect(dart.get("lib.d.ts")).toContain('@JS("Root.MyLib")');
  });
});

describe("literal names (RC2-005, RC2-018)", () => {
  const types = async (source: string, target: OutputTarget = "js_interop") => (await render({ "a.d.ts": source }, { target })).dart.get("a.d.ts")!;

  test("a literal name never equals the type's own name", async () => {
    const dart = await types('export declare class Foo_bar { Foo(k: "bar"): void; Foo(k: "baz"): void; static Foo(k: "bar"): void; static Foo(k: "qux"): void }');
    expect(dart).not.toContain("void Foo_bar(");
    expect(dart).toContain("external void Foo_1(String k);");
    expect(dart).toContain("external void Foo_baz(String k);");
    expect(dart).toContain("external static void Foo_qux(String k);");
  });

  test("the type's own name is the one it is emitted under: an alias's, or its only export's", async () => {
    expect(await types('export type Opt_on = { Opt(k: "on"): void; Opt(k: "off"): void };')).not.toContain("void Opt_on(");
    expect(await types('declare class X { Foo(k: "bar"): void; Foo(k: "baz"): void }\nexport { X as Foo_bar };')).not.toContain("void Foo_bar(");
  });

  test.each(TARGETS)("a member named like the only name its class or enum is exported under is renamed, %s", async (target) => {
    const dart = await types("declare class Hidden { Shown(): void }\nexport { Hidden as Shown };\ndeclare enum E { Pub }\nexport { E as Pub };", target);
    expect(dart).toContain("external void JS$Shown();");
    // package:js binds an enum member that is no plain static beside the class.
    expect(dart).toContain(target === "js_interop" ? "external static num get JS$Pub;" : "external num get Pub_JS$Pub;");
  });

  test("a top-level literal name stays clear of a static bound beside its class", async () => {
    const dart = await types(
      [
        'export declare function on(e: "click"): void;',
        'export declare function on(e: "hover"): void;',
        "export declare namespace N { class P { click(): void } class on extends P { static click(): void } }",
      ].join("\n"),
    );
    const names = [...dart.matchAll(/^external .*?([\w$]+)\(/gm)].map((match) => match[1]);
    expect(new Set(names).size).toBe(names.length);
  });

  test("a position every overload shares a literal at does not key; the next one does", async () => {
    const dart = await types(
      [
        'export declare function on(kind: "ev", name: "click"): void;',
        'export declare function on(kind: "ev", name: "hover"): void;',
        'export declare class T { at(kind: "ev", name: "up"): void; at(kind: "ev", name: "down"): void; same(kind: "ev"): void; same(kind: "ev", n: number): void }',
      ].join("\n"),
    );
    for (const name of ["on_click", "on_hover", "at_up", "at_down", "same_1", "same_2"]) expect(dart).toContain(` ${name}(`);
  });
});

describe("inherited names are compared as Dart names (RC2-006, D-50)", () => {
  test("a name two supertypes give different JavaScript keys is restated once, from the nearest", async () => {
    const { dart } = await render(
      {
        "a.d.ts": [
          'export interface A { on(e: "click"): string; on(e: "hover"): string; foo(x: number): void; foo(x: string): void; readonly "a-b": string }',
          "export interface B { on_click(): number; foo_1(): void; JS$a_b: string }",
          "export interface C extends A, B {}",
          "export interface D extends C, B {}",
          "export interface Own extends A, B { on_click(): boolean }",
        ].join("\n"),
      },
      { target: "js_interop" },
    );
    const text = dart.get("a.d.ts")!;
    const body = (name: string) => text.slice(text.indexOf(`extension type ${name}._`)).split("\n}")[0];
    expect(body("C")).toContain('@JS("on")\n  external String on_click(String e);');
    expect(body("C")).toContain('@JS("foo")\n  external void foo_1(num x);');
    expect(body("C")).not.toContain("on_hover");
    expect(body("C")).not.toContain("foo_2");
    // The getter and the setter that hides the other supertype's bind one key.
    expect(body("C")).toContain("getProperty<JSString>('a-b'.toJS)");
    expect(body("C")).toContain("setProperty('a-b'.toJS, value.toJS)");
    // C's restatement and B's own member are two declarations again.
    expect(body("D")).toContain("external String on_click(String e);");
    expect(body("Own").match(/ on_click\(/g)).toHaveLength(1);
    expect(body("Own")).toContain("external bool on_click();");
  });
});

describe("the two halves of a class merge as TypeScript merges them (RC2-007, D-60)", () => {
  const merge = async (source: string) => {
    const { program, dart } = await render({ "a.d.ts": source }, { target: "js_interop" });
    return { conflicts: program.report?.semantic.diagnostics.map((each) => each.code) ?? [], dart: dart.get("a.d.ts")! };
  };

  // Each pair is accepted by `tsc --strict`.
  test.each([
    ["a static and an instance member", "static a: number", "a: string"],
    ["the class's own static and instance member", "static a: number; a: number", "b: string"],
    ["an explicit public property", "public a: number", "a: number"],
    ["an explicit public accessor and a property", "public get a(): number; public set a(v: number)", "a: number"],
    ["an alias", "a: Text", "a: string"],
    ["a generic alias", "a: ListOf<string>", "a: string[]"],
    ["an alias inside a union", "a: Either | boolean", "a: string | number | boolean"],
    ["Array<T> and T[]", "a: Array<string>", "a: string[]"],
    ["ReadonlyArray<T> and readonly T[]", "a: ReadonlyArray<string>", "a: readonly string[]"],
    ["the order of a union", "a: string | number", "a: number | string"],
    ["a function type's parameter names", "a: (x: number) => void", "a: (y: number) => void"],
    ["undefined on an optional property", "a?: number", "a?: number | undefined"],
    ["an object literal and its alias", "a: { x: number }", "a: Shape"],
  ])("%s", async (_, inClass, inInterface) => {
    const { conflicts, dart } = await merge(
      [
        "type Text = string;",
        "type ListOf<T> = T[];",
        "type Either = string | number;",
        "type Shape = { x: number };",
        `export declare class Box { ${inClass} }`,
        `export interface Box { ${inInterface} }`,
      ].join("\n"),
    );
    expect(conflicts).toEqual([]);
    expect(dart).not.toContain("Box_2");
  });

  test("a type parameter's constraint and default compare as types too", async () => {
    const { conflicts, dart } = await merge(
      "type Text = string;\nexport declare class Box<T extends Text = Text> { a: T }\nexport interface Box<T extends string = string> { b: T }",
    );
    expect(conflicts).toEqual([]);
    expect(dart).not.toContain("Box_2");
  });

  test("an accessor and a property, or a method written twice, are one member", async () => {
    const { dart } = await merge(
      "export declare class Box { get a(): number; set b(v: number); public m(): void }\nexport interface Box { a: number; b: number; m(): void }",
    );
    expect(dart).not.toMatch(/ [abm]_\d/);
    // Read-only, as in TypeScript: the accessor has no setter.
    expect(dart).not.toContain("set a(");
    expect(dart).toContain("external num get b;");
    expect(dart).toContain("external set b(num value);");
  });

  // Each pair is rejected by `tsc --strict` (TS2687, TS2717).
  test.each([
    ["another type", "a: number", "a: string"],
    ["an alias of another type", "a: Text", "a: number"],
    ["optional and required", "a?: number", "a: number"],
    ["null on an optional property", "a?: number", "a?: number | null"],
    ["readonly and writable", "a: number", "readonly a: number"],
    ["protected and public", "protected a: number", "a: number"],
    ["a function type with another parameter", "a: (x: number) => void", "a: (x: string) => void"],
  ])("still refused: %s", async (_, inClass, inInterface) => {
    const { conflicts, dart } = await merge(
      `type Text = string;\nexport declare class Box { ${inClass} }\nexport interface Box { ${inInterface} }`,
    );
    expect(conflicts).toContain("DECLARATION_MERGE_CONFLICT");
    expect(dart).toContain("Box_2");
  });
});

describe("overloads of an exported name with a leading underscore (VFY-003, HD-30)", () => {
  const SOURCES = {
    "a.d.ts":
      "export declare function _fn(a: number): void;\nexport declare function _fn(a: string): void;\nexport declare function _one(): void;\nexport declare const _value: number;",
    "index.d.ts": 'export { _fn, _one, _value } from "./a";',
  };

  test("package:js output spells them JS$_fn_1, and barrels show those", async () => {
    const { dart } = await render(SOURCES, { target: "package:js" });
    const a = dart.get("a.d.ts")!;
    expect(a).toContain('@JS("_fn")\nexternal void JS$_fn_1(num a);');
    expect(a).toContain('@JS("_fn")\nexternal void JS$_fn_2(String a);');
    expect(a).not.toMatch(/ _fn_\d/);
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' show JS$_fn_1, JS$_fn_2, JS$_one, JS$_value;"]);
  });

  test("dart:js_interop output keeps $fn_1, and a barrel gives the same name", async () => {
    const { dart } = await render(SOURCES, { target: "js_interop" });
    expect(dart.get("a.d.ts")).toContain("external void $fn_1(num a);");
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' show $fn_1, $fn_2, JS$_one, JS$_value;"]);
  });
});

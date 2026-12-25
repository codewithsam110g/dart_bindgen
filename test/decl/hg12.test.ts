import { describe, expect, test } from "vitest";
import { OutputTarget } from "../../src/engine/emitter/targets";
import { TestProgram, TestProgramOptions, withTestProgram } from "../linker/test-program";

/**
 * HG-12: the closing audit's CL5-001 to CL5-004 and CL5-006 to CL5-008. The
 * Dart gates run the same shapes with consumers: `def_files/synthetic/hg12/`.
 */

const TARGETS: OutputTarget[] = ["package:js", "js_interop"];

const render = (sources: Record<string, string>, target: OutputTarget): Promise<TestProgram> =>
  withTestProgram(sources, { target } satisfies TestProgramOptions, (program) => program);

const directives = (dart: string | undefined): string[] => (dart ?? "").split("\n").filter((line) => line.startsWith("export "));
/** The functions and constants a library declares, in order. */
const declared = (dart: string | undefined): string[] =>
  [...(dart ?? "").matchAll(/^external .*?([\w$]+)(?:\(.*\))?;$/gm)].map((match) => match[1]);

const overloads = (name: string) => `export declare function ${name}(x: number): void;\nexport declare function ${name}(x: string): void;`;
const keyed = (name: string) => `export declare function ${name}(e: "click"): void;\nexport declare function ${name}(e: "hover"): void;`;
const single = (name: string) => `export declare function ${name}(): void;`;

describe("a made-up name gives way to an exported one (CL5-001, D-65)", () => {
  test.each(["b", "mid"])("a renamed export beside a star that has the name, through ./%s", async (star) => {
    const sources = {
      "a.d.ts": `${keyed("on")}\n${overloads("f")}`,
      "b.d.ts": `${single("listen_click")}\n${single("g_1")}\n${single("g_1_2")}`,
      "mid.d.ts": 'export * from "./b";',
      "index.d.ts": `export * from "./${star}";\nexport { on as listen, f as g } from "./a";`,
    };
    const js = await render(sources, "js_interop");
    expect(directives(js.dart.get("index.d.ts"))).toEqual([`export '${star}.dart';`]);
    expect(declared(js.dart.get("index.d.ts"))).toEqual(["listen_1", "listen_hover", "g_1_3", "g_2"]);
    expect(js.diagnostics).toEqual([]);
    const legacy = await render(sources, "package:js");
    expect(directives(legacy.dart.get("index.d.ts"))).toEqual([`export '${star}.dart';`]);
    expect(declared(legacy.dart.get("index.d.ts"))).toEqual(["listen_1", "listen_2", "g_1_3", "g_2"]);
  });

  test("an alias in the declaring file", async () => {
    const source = `${keyed("on")}\n${overloads("sum")}\n${single("other")}\nexport { other as on_click, other as sum_2 };`;
    const { dart, diagnostics } = await render({ "a.d.ts": source }, "js_interop");
    expect(declared(dart.get("a.d.ts"))).toEqual(["on_1", "on_hover", "sum_1", "sum_2_2", "other", "on_click", "sum_2"]);
    expect(diagnostics).toEqual([]);
  });

  test.each(TARGETS)("a name declared after the overloads, %s", async (target) => {
    const { dart } = await render({ "a.d.ts": `${overloads("g")}\n${single("g_1")}` }, target);
    expect(declared(dart.get("a.d.ts"))).toEqual(["g_1_2", "g_2", "g_1"]);
  });

  test.each(TARGETS)("overloads and the name meet only in a barrel: the declaring library gives way, %s", async (target) => {
    for (const index of ['export * from "./a";\nexport * from "./b";', 'export { g } from "./a";\nexport { g_1 } from "./b";']) {
      const { dart } = await render({ "a.d.ts": overloads("g"), "b.d.ts": single("g_1"), "index.d.ts": index }, target);
      expect(declared(dart.get("a.d.ts"))).toEqual(["g_1_2", "g_2"]);
      expect(directives(dart.get("index.d.ts")).join("\n")).not.toContain("hide");
    }
  });

  test.each(TARGETS)("the declaring file has the star, and the name is a class's, %s", async (target) => {
    const { dart } = await render(
      { "b.d.ts": "export declare class g_1 { x: number }", "a.d.ts": `export * from "./b";\n${overloads("g")}` },
      target,
    );
    expect(directives(dart.get("a.d.ts"))).toEqual(["export 'b.dart';"]);
    expect(declared(dart.get("a.d.ts"))).toEqual(["g_1_2", "g_2"]);
  });

  test("an interface of a literal name reaches the overload in another library", async () => {
    const { dart } = await render(
      { "a.d.ts": keyed("g"), "b.d.ts": "export interface g_hover { x: number }", "index.d.ts": 'export { g } from "./a";\nexport * from "./b";' },
      "js_interop",
    );
    expect(declared(dart.get("a.d.ts"))).toEqual(["g_click", "g_2"]);
  });

  test("without a clash every name stays", async () => {
    const { dart } = await render({ "a.d.ts": overloads("g"), "b.d.ts": single("g_3"), "index.d.ts": 'export * from "./a";\nexport * from "./b";' }, "js_interop");
    expect(declared(dart.get("a.d.ts"))).toEqual(["g_1", "g_2"]);
  });
});

/** `export-names.test.ts` looks for these over random programs; each is the smallest program of its class. */
describe("which TypeScript name a star brings decides, not how Dart spells it (D-65)", () => {
  const index = async (sources: Record<string, string>, target: OutputTarget) => (await render(sources, target)).dart.get("index.d.ts");

  test.each(TARGETS)("a declaration hidden under one name stays under its other, %s", async (target) => {
    const dart = await index(
      { "b.d.ts": `${single("f_1")}\nexport { f_1 as shown };`, "index.d.ts": `export * from "./b";\n${single("shown")}` },
      target,
    );
    expect(directives(dart)).toEqual(["export 'b.dart' hide shown;"]);
  });

  test.each(TARGETS)("an overload of an ambiguous name takes nothing from a real export, %s", async (target) => {
    const dart = await index(
      { "a.d.ts": overloads("f"), "b.d.ts": overloads("f"), "c.d.ts": single("f_1"), "index.d.ts": 'export * from "./a";\nexport * from "./b";\nexport * from "./c";' },
      target,
    );
    expect(directives(dart)).toEqual(["export 'a.dart' hide f_1, f_2;", "export 'b.dart' hide f_1, f_2;", "export 'c.dart';"]);
  });

  test.each(TARGETS)("what a module does not export takes nothing either, %s", async (target) => {
    const dart = await index(
      {
        "a.d.ts": "declare class System { x: number }\nexport declare function use(s: System): void;\nexport {};",
        "b.d.ts": "export interface System { y: number }",
        "index.d.ts": 'export * from "./a";\nexport * from "./b";',
      },
      target,
    );
    expect(directives(dart)[0]).toContain("export 'a.dart' hide System");
    expect(directives(dart)[1]).toBe("export 'b.dart';");
  });

  test.each(TARGETS)("a library's own unexported value gives its name up, and so does a type (D-67), %s", async (target) => {
    const value = await render({ "b.d.ts": `${single("f")}\n${single("f_2")}`, "a.d.ts": 'declare function f(x: number): void;\nexport * from "./b";' }, target);
    expect(directives(value.dart.get("a.d.ts"))).toEqual(["export 'b.dart';"]);
    expect(value.dart.get("a.d.ts")).toContain('@JS("f")\nexternal void f$private(num x);');
    const type = await render({ "b.d.ts": "export interface P { x: number }", "a.d.ts": 'type P = { y: number };\nexport declare function use(p: P): void;\nexport * from "./b";' }, target);
    expect(directives(type.dart.get("a.d.ts"))).toEqual(["export 'b.dart';"]);
    expect(type.dart.get("a.d.ts")).toContain("external void use(P$private p);");
  });

  test.each(TARGETS)("two made-up names never meet, %s", async (target) => {
    // `f_2_2`: the second overload of `f` beside a real `f_2`, and the second overload of `f_2`.
    const { dart } = await render(
      { "b.d.ts": `${overloads("f")}\n${single("f_2")}`, "index.d.ts": `export * from "./b";\n${overloads("f_2")}` },
      target,
    );
    const names = [...declared(dart.get("b.d.ts")), ...declared(dart.get("index.d.ts"))];
    expect(new Set(names).size).toBe(names.length);
  });

  test.each(TARGETS)("a suffix is not a name declared further down, %s", async (target) => {
    const { dart } = await render({ "a.d.ts": `declare function g(x: number): void;\n${single("h")}\nexport { h as g };\n${single("g_2")}` }, target);
    const text = dart.get("a.d.ts")!;
    expect(text).toContain("external void g_2();");
  });

  test.each(TARGETS)("a list that asks for an ambiguous name gets the first star's, %s", async (target) => {
    const sources = { "a.d.ts": single("f"), "b.d.ts": single("f"), "both.d.ts": 'export * from "./b";\nexport * from "./a";', "index.d.ts": 'export { f } from "./both";' };
    expect(directives(await index(sources, target))).toEqual(["export 'b.dart' show f;"]);
  });
});

describe("a re-export without a new name keeps the library's names (CL5-002, D-65)", () => {
  test.each(TARGETS)("overloads beside the constant their number would take, %s", async (target) => {
    const { dart } = await render(
      {
        "a.d.ts": `export declare const fn_1: number;\n${overloads("fn")}`,
        "index.d.ts": 'export { fn, fn_1 } from "./a";',
        "again.d.ts": 'import { fn, fn_1 } from "./index";\nexport { fn, fn_1 };',
        "only.d.ts": 'export { fn } from "./a";',
        "renamed.d.ts": 'export { fn as go, fn_1 } from "./a";',
      },
      target,
    );
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' show fn_1, fn_1_2, fn_2;"]);
    expect(directives(dart.get("again.d.ts"))).toEqual(["export 'a.dart' show fn_1, fn_1_2, fn_2;"]);
    expect(directives(dart.get("only.d.ts"))).toEqual(["export 'a.dart' show fn_1_2, fn_2;"]);
    expect(directives(dart.get("renamed.d.ts"))).toEqual(["export 'a.dart' show fn_1;"]);
    for (const barrel of ["index", "again", "only"]) expect(declared(dart.get(`${barrel}.d.ts`))).toEqual([]);
    expect(declared(dart.get("renamed.d.ts"))).toEqual(["go_1", "go_2"]);
  });

  test.each(TARGETS)("a declaration known by its one alias, %s", async (target) => {
    const { dart } = await render(
      {
        "a.d.ts": `declare function impl(x: number): void;\ndeclare function impl(x: string): void;\n${single("g_1")}\nexport { impl as g };`,
        "index.d.ts": 'export { g, g_1 } from "./a";',
      },
      target,
    );
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' show g_1, g_1_2, g_2;"]);
    expect(declared(dart.get("index.d.ts"))).toEqual([]);
  });

  test("a class beside a function of its name is listed under it (D-67)", async () => {
    // @mapbox/point-geometry: Dart has one of the two under the name, the class.
    const { dart } = await render(
      { "a.d.ts": "export declare function P(x: number): void;\nexport declare class P { x: number }", "index.d.ts": 'export { P } from "./a";' },
      "js_interop",
    );
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' show JS$P, P;"]);
  });
});

describe("an explicit export hides everything a star brings for the name (CL5-008, D-65)", () => {
  const hides = async (sources: Record<string, string>, target: OutputTarget = "js_interop") =>
    directives((await render(sources, target)).dart.get("index.d.ts"));

  test("whichever library has the literal names", async () => {
    const index = 'export * from "./b";\nexport { on } from "./a";';
    expect(await hides({ "a.d.ts": overloads("on"), "b.d.ts": keyed("on"), "index.d.ts": index })).toEqual([
      "export 'a.dart' show on_1, on_2;",
      "export 'b.dart' hide on_click, on_hover;",
    ]);
    expect(await hides({ "a.d.ts": keyed("on"), "b.d.ts": overloads("on"), "index.d.ts": index })).toEqual([
      "export 'a.dart' show on_click, on_hover;",
      "export 'b.dart' hide on_1, on_2;",
    ]);
  });

  test("$pub_1 and JS$_pub_1 are one TypeScript name", async () => {
    const sources = {
      "a.d.ts": "declare function implA(x: number): void;\ndeclare function implA(x: string): void;\nexport { implA as _pub };",
      "b.d.ts": overloads("_pub"),
      "index.d.ts": 'export * from "./a";\nexport * from "./b";\nexport { _pub } from "./a";',
    };
    expect(await hides(sources)).toEqual(["export 'a.dart';", "export 'b.dart' hide $pub_1, $pub_2;"]);
  });

  test("the module's own declaration, a renamed one and a class are explicit too", async () => {
    const b = keyed("on");
    const hidden = "export 'b.dart' hide on_click, on_hover;";
    expect(await hides({ "b.d.ts": b, "index.d.ts": `export * from "./b";\n${single("on")}` })).toEqual([hidden]);
    expect(await hides({ "b.d.ts": b, "a.d.ts": overloads("f"), "index.d.ts": 'export * from "./b";\nexport { f as on } from "./a";' })).toEqual([hidden]);
    expect(await hides({ "b.d.ts": b, "index.d.ts": 'export * from "./b";\nexport declare class on { x: number }' })).toEqual([hidden]);
  });

  test("a name the star itself has as an alias, two barrels away", async () => {
    const sources = {
      "a.d.ts": overloads("on"),
      "c.d.ts": keyed("other"),
      "b.d.ts": 'export { other as on } from "./c";',
      "mid.d.ts": 'export * from "./b";',
      "index.d.ts": 'export * from "./mid";\nexport { on } from "./a";',
    };
    expect(await hides(sources)).toEqual(["export 'a.dart' show on_1, on_2;", "export 'mid.dart' hide on_click, on_hover;"]);
  });

  test("the same declaration reached both ways is not hidden", async () => {
    expect(await hides({ "b.d.ts": keyed("on"), "index.d.ts": 'export * from "./b";\nexport { on } from "./b";' })).toEqual(["export 'b.dart';"]);
  });
});

describe("a namespace with no declaration of its own as the export (CL5-007)", () => {
  const NS = "export declare namespace NS { function foo(): number; namespace Inner { function deep(): number } interface Ty { x: number } }";

  test.each(TARGETS)("its members are re-exported, %s", async (target) => {
    const { dart } = await render(
      {
        "a.d.ts": NS,
        "listed.d.ts": 'export { NS } from "./a";',
        "default.d.ts": 'import { NS as Renamed } from "./a";\nexport default Renamed;',
        "equals.d.ts": 'import { NS } from "./a";\nexport = NS;',
        "inner.d.ts": 'import { NS } from "./a";\nexport = NS.Inner;',
        "global.d.ts": "declare namespace G { function go(): number }",
        "reference.d.ts": '/// <reference path="./global.d.ts" />\nexport = G;',
      },
      target,
    );
    const all = directives(dart.get("listed.d.ts"));
    expect(all[0]).toContain("show Ty, ");
    expect(directives(dart.get("default.d.ts"))).toEqual(all);
    expect(directives(dart.get("equals.d.ts"))).toEqual(all);
    expect(directives(dart.get("inner.d.ts"))).toEqual(["export 'a.dart' show deep;"]);
    expect(directives(dart.get("reference.d.ts"))).toEqual(["export 'global.dart' show go;"]);
  });

  test.each([
    ["class", "export declare class NS { x: number }"],
    ["function", "export declare function NS(): void;"],
    ["constant", "export declare const NS: number;"],
  ])("merged with a %s it stays that declaration (I-18)", async (_, head) => {
    const { dart } = await render({ "a.d.ts": `${head}\n${NS}`, "index.d.ts": 'import { NS } from "./a";\nexport default NS;' }, "js_interop");
    expect(directives(dart.get("index.d.ts"))).toEqual(["export 'a.dart' show NS;"]);
  });
});

describe("a restated member has the name it restates (CL5-003, D-50)", () => {
  const body = async (source: string, name: string) => {
    const text = (await render({ "a.d.ts": source }, "js_interop")).dart.get("a.d.ts")!;
    return text.slice(text.indexOf(`extension type ${name}._`)).split("\n}")[0];
  };
  const PARENTS = "export interface A { toString(): string }\nexport interface P { JS$toString: string }\nexport interface M { JS$toString(): number }\n";

  test.each([
    ["a property", "export interface C extends A, P {}", 'JS$toString();'],
    ["a method", "export interface C extends A, M {}", 'JS$toString();'],
    ["the other order", "export interface C extends P, A {}", "get JS$toString;"],
    ["one level down", "export interface In extends A, P {}\nexport interface C extends In, M {}", "JS$toString();"],
  ])("toString() and JS$toString: %s", async (_, source, member) => {
    const text = await body(PARENTS + source, "C");
    expect(text).toContain(`external String ${member}`);
    expect(text).not.toContain("JS$toString_");
  });

  test("a type with a toString() of its own restates the inherited name as well", async () => {
    const text = await body(`${PARENTS}export interface C extends A, P { toString(): string }`, "C");
    expect(text).toContain("external String JS$toString_();");
    expect(text).toContain("external String JS$toString();");
  });

  test("a static toString below an inherited one is a top-level name", async () => {
    const source = "export declare class N { toString(): string }\nexport declare class K extends N { static toString(): string }";
    const { dart } = await render({ "a.d.ts": source }, "js_interop");
    expect(dart.get("a.d.ts")).toContain("external String K_JS$toString();");
    expect(await body(source, "K")).not.toContain("static");
  });
});

describe("merging compares types as TypeScript does (CL5-004, D-60)", () => {
  const TYPES = [
    "type MaybeNum = number | undefined;", "type NullNum = number | null;", "type Undef = undefined;",
    "type Ro = readonly number[];", "type May<T> = T | undefined;", "interface Foo<T> { a: T }",
  ].join("\n");
  const conflicts = async (inClass: string, inInterface: string) => {
    const { program, dart } = await render(
      { "a.d.ts": `${TYPES}\nexport declare class Box { ${inClass} }\nexport interface Box { ${inInterface} }` },
      "js_interop",
    );
    const refused = program.report.semantic.diagnostics.some((each) => each.code === "DECLARATION_MERGE_CONFLICT");
    expect(dart.get("a.d.ts")!.includes("Box_2")).toBe(refused);
    return refused;
  };

  // Each pair is accepted by `tsc --strict` (5.8.3 and 6.0.2).
  test.each([
    ["x?: number | undefined", "x?: MaybeNum"],
    ['x?: "null" | undefined', 'x?: "null"'],
    ["x?: number", "x?: number | Undef"],
    ["x?: number", "x?: May<number>"],
    ["x?: number | null", "x?: number | null | undefined"],
    ["x?: Foo<null>", "x?: Foo<null> | undefined"],
    ["x: number | null", "x: NullNum"],
    ["x: Ro", "x: ReadonlyArray<number>"],
    ["x: (a?: number) => void", "x: (a?: number | undefined) => void"],
    ["x: [number, string?]", "x: [number, (string | undefined)?]"],
    ["x: boolean", "x: true | false"],
  ])("merges %s and %s", async (a, b) => expect(await conflicts(a, b)).toBe(false));

  // Each pair is rejected (TS2717).
  test.each([
    ["x: number[]", "x: ReadonlyArray<number>"],
    ["x: number[]", "x: Ro"],
    ["x: [number, string]", "x: readonly [number, string]"],
    ["x: number[][]", "x: (readonly number[])[]"],
    ["x?: number", "x?: NullNum"],
    ["x: number | null", "x: number | undefined"],
    ["x: number | null", "x: number | null | undefined"],
    ['x?: "null"', "x?: null"],
    ["x: number", "x: May<number>"],
    ["x: (a?: number) => void", "x: (a?: number | null) => void"],
  ])("refuses %s and %s", async (a, b) => expect(await conflicts(a, b)).toBe(true));
});

describe("package:js heritage is read from the class bodies (CL5-006, D-63)", () => {
  const BASE = [
    "export declare class Base { foo(): void }",
    "export declare class Mid extends Base { foo: number }",
    "export interface I { foo(): void }",
    "export interface P { foo: number }",
  ].join("\n");
  const pjs = async (source: string) => {
    const { dart, diagnostics } = await render({ "a.d.ts": `${BASE}\n${source}` }, "package:js");
    return { text: dart.get("a.d.ts")!, codes: diagnostics.map((each) => each.slice(1, each.indexOf("]"))) };
  };

  test("an interface that fits the class body is kept, at any depth", async () => {
    const { text, codes } = await pjs(
      "export declare class Sub extends Mid implements I {}\nexport declare class Deep extends Sub implements I {}\nexport declare class Own extends Base implements I { foo: number }",
    );
    expect(text).toContain("class Sub extends Mid implements I {");
    expect(text).toContain("class Deep extends Sub implements I {");
    expect(text).toContain("class Own extends Base implements I {");
    expect(codes).toEqual(["MEMBER_KIND_CONFLICT", "MEMBER_KIND_CONFLICT"]);
  });

  test("one that fits only the renamed member is left out", async () => {
    const { text, codes } = await pjs("export declare class Sub extends Mid implements P {}");
    expect(text).toContain("class Sub extends Mid {");
    expect(codes).toContain("HERITAGE_KIND_CONFLICT");
  });

  test("a property below, a method above: the same the other way round", async () => {
    const { text } = await pjs(
      "export declare class A { bar: number }\nexport declare class B extends A { bar(): void }\nexport interface J { bar: number }\nexport declare class C extends B implements J {}",
    );
    expect(text).toContain("class C extends B implements J {");
  });

  test("a renamed accessor pair is reported once", async () => {
    const { text, codes } = await pjs("export declare class Pair extends Base { get foo(): number; set foo(v: number) }");
    expect(text.match(/foo is JS\$foo/g)).toHaveLength(2); // Mid's and Pair's.
    expect(codes).toEqual(["MEMBER_KIND_CONFLICT", "MEMBER_KIND_CONFLICT"]);
  });
});

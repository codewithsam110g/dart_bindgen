import { describe, expect, test } from "vitest";
import { createMemoryFileSystem, generate } from "../../src/api/index";
import { BackendDiagnostic } from "../../src/engine/emitter/backend";
import { LibraryDraft } from "../../src/engine/emitter/packagejs/index";
import { ProgramIndex } from "../../src/engine/emitter/packagejs/program";
import { reachabilityDiagnostics } from "../../src/engine/emitter/packagejs/reachable";
import { OutputTarget } from "../../src/engine/emitter/targets";

/**
 * D-67: a name TypeScript exports leads to that export in the Dart library.
 * `export-names.test.ts` checks random programs; the Dart gates compile and run
 * `def_files/synthetic/i25/`.
 */

const TARGETS: OutputTarget[] = ["package:js", "js_interop"];

async function render(sources: Record<string, string>, target: OutputTarget) {
  const files = Object.fromEntries(Object.entries(sources).map(([name, text]) => [`/p/${name}.d.ts`, text]));
  const result = await generate({ fileSystem: createMemoryFileSystem(files), inputs: Object.keys(files), target });
  expect(result.ok).toBe(true);
  return {
    dart: Object.fromEntries(result.files.map((file) => [file.path.replace(/\.dart$/, ""), file.content])),
    codes: result.diagnostics.map((diagnostic) => diagnostic.code),
  };
}

const DECLARES = (name: string) =>
  new RegExp(
    `^(?:external (?:[\\w$<>?.]+ )*(?=[\\w$]+[(;<])|extension type (?:const )?|(?:abstract )?class |typedef |extension )${name.replace(/\$/g, "\\$")}(?![\\w$])`,
    "m",
  );
/** A declaration with its body, by its name. */
function declaration(dart: string, name: string): string | undefined {
  const at = DECLARES(name).exec(dart)?.index;
  if (at === undefined) return undefined;
  const text = dart.slice(at);
  const [line] = text.split("\n", 1);
  return line.endsWith("{") ? text.slice(0, text.indexOf("\n}") + 2) : line;
}
/** What a library shows under a name: its own declaration, or the one `b` has where the export lets it through. */
function shown(dart: Record<string, string>, name: string): string | undefined {
  const own = declaration(dart.index, name);
  if (own) return own;
  const [, show, hide] = /^export 'b\.dart'(?: show ([^;]+?))?(?: hide ([^;]+))?;/m.exec(dart.index) ?? [];
  if ((show && !show.split(", ").includes(name)) || hide?.split(", ").includes(name)) return undefined;
  return declaration(dart.b, name);
}

const kinds = (mark: string): Record<string, string> => ({
  type: `type P = { ${mark}: number };`,
  interface: `interface P { ${mark}: number }`,
  class: `declare class P { ${mark}: number }`,
  enum: `declare enum P { ${mark} = 1 }`,
  constant: `declare const P: { ${mark}: number };`,
  function: `declare function P(${mark}: number): void;`,
});
const PRIVATE: Record<string, string> = {
  ...kinds("p_L"),
  overloads: "declare function P(p_L: number): void;\ndeclare function P(p_L: string): void;",
  namespace: "declare namespace P { const p_L: number; }",
  member: "export declare namespace B { interface P { p_L: number } function f(p: P): void }",
  // The made-up name of the literal, and of a union.
  literal: "export declare function u(x: { p_L: number }): void;",
};
const VIA: Record<string, string> = {
  star: 'export * from "./b";',
  list: 'export { P } from "./b";',
  alias: 'export { R as P } from "./b";',
};

describe.each(TARGETS)("a private declaration gives an exported name up, %s", (target) => {
  describe.each(Object.keys(VIA))("through a %s", (via) => {
    test.each(Object.keys(PRIVATE))("%s", async (own) => {
      for (const [kind, text] of Object.entries(kinds("p_E"))) {
        // The made-up name of the literal takes the place of `P` in that program.
        const name = own === "literal" ? "Anon_u_overload_0_param_0_x" : "P";
        const swap = (source: string) => source.replace(/\bP\b/g, name);
        const exported = `export ${via === "alias" ? text.replace(/\bP\b/, "R") : swap(text)}`;
        const uses = ["type", "interface", "class"].includes(own) ? "export declare function use(x: P): void;" : "";
        const { dart, codes } = await render({ b: exported, index: `${PRIVATE[own]}\n${uses}\n${swap(VIA[via])}` }, target);
        const label = `${own} against ${kind}\n${dart.index}`;
        const found = shown(dart, name);
        expect(found, label).toBeDefined();
        if (via === "alias" && ["type", "interface", "class", "enum"].includes(kind)) {
          expect(found, label).toContain(`typedef ${name} = `);
          expect(found, label).toMatch(/\bR;$/);
        } else if (kind !== "constant") expect(found, label).toContain("p_E");
        else expect(found, label).not.toContain("p_L");
        expect(codes, label).not.toContain("EXPORT_NOT_REACHABLE");
        if (own in kinds("")) {
          expect(declaration(dart.index, "P$private"), label).toBeDefined();
          expect(dart.index).toContain("/// Private to `index.d.ts`; not the exported `P`.\n");
          if (uses) expect(dart.index).toContain("external void use(P$private x);");
        }
        if (own === "member") expect(declaration(dart.index, "B_P"), label).toContain("p_L");
        if (own === "literal") expect(declaration(dart.index, "Anon_u_overload_0_param_0_x_2"), label).toContain("p_L");
      }
    });
  });
});

describe.each(TARGETS)("a private type that is the exported one is not written, %s", (target) => {
  const fold = async (exported: string, own: string, more: Record<string, string> = {}) =>
    (await render({ b: exported, index: `${own}\nexport declare function use(x: P): void;\nexport * from "./b";`, ...more }, target)).dart;

  test.each([
    ["a literal, in another order", "export interface P { x: number; y?: string }", "type P = { y?: string | undefined; x: number };"],
    ["two interfaces", "export interface P { m(a: number): void; readonly r: string }", "interface P { readonly r: string; m(b: number): void }"],
    ["itself", "export interface P { next: P | null }", "interface P { next: null | P }"],
    ["a union", "export type P = string | number;", "type P = number | string;"],
  ])("%s", async (_, exported, own) => {
    const dart = await fold(exported, own);
    expect(dart.index).toContain("import 'b.dart' show P;");
    expect(dart.index).toContain("external void use(P x);");
    expect(dart.index).not.toContain("private");
    expect(dart.index).toContain("export 'b.dart';");
  });

  test("other private types it uses, which are the exported ones too", async () => {
    const both = (word: string) => `${word}interface Q { p: P }\n${word}interface P { q: Q; n: number }`;
    const dart = await fold(both("export "), both(""));
    expect(dart.index).not.toContain("private");
    const other = await fold(both("export "), both("").replace("n: number", "n: string"));
    expect(declaration(other.index, "P$private")).toContain("Q$private get q;");
  });

  test.each([
    ["a member's type", "interface P { x: string }"],
    ["one is optional", "interface P { x?: number }"],
    ["one is readonly", "interface P { readonly x: number }"],
    ["a member more", "interface P { x: number; y: number }"],
    ["a type parameter", "interface P<T = number> { x: number }"],
    ["heritage", "interface A { }\ninterface P extends A { x: number }"],
    ["a class is a value", "declare class P { x: number }"],
    ["a type the IR has no form for", "interface P { x: number; y: `a${string}` }"],
  ])("not when they differ: %s", async (_, own) => {
    const dart = await fold("export interface P { x: number }", own);
    expect(declaration(dart.index, "P$private")).toBeDefined();
    expect(dart.index).toMatch(/use\(P\$private(<\w+>)? x\)/);
  });

  test("a member another library restates from the file refers to the exported one as well", async () => {
    const dart = await fold("export interface P { x: number }", "type P = { x: number };\nexport declare class Base { m(p: P): P }", {
      sub: 'import { Base } from "./index";\nexport declare class Sub extends Base { m(p: any): any }\nexport declare const held: Parameters<Base["m"]>;',
    });
    expect(Object.values(dart).join("\n")).not.toContain("private");
  });
});

describe.each(TARGETS)("names, %s", (target) => {
  test("a class and a function of one name: the class has it, everywhere", async () => {
    const point = "export declare function P(x: number): P;\nexport declare class P { x: number; clone(): P }\nexport declare namespace P { const zero: P; }";
    const { dart } = await render({ b: point, index: 'export * from "./b";\nexport { P as Q } from "./b";\nimport { P } from "./b";\nexport declare function use(p: P): void;' }, target);
    expect(declaration(dart.b, "P")).toContain("external P clone();");
    expect(dart.b).toContain("external P JS$P(num x);");
    expect(dart.b).toContain("external P get zero;");
    expect(dart.index).toContain("typedef Q = P;");
    expect(dart.index).toContain("external P JS$Q(num x);");
    expect(dart.index).toContain("external void use(P p);");
    const overloads = await render({ b: "export declare class P { x: number }\nexport declare function P(x: number): P;\nexport declare function P(x: string): P;" }, target);
    expect(overloads.dart.b).toContain("external P JS$P_1(num x);");
    expect(overloads.dart.b).toContain("external P JS$P_2(String x);");
  });

  test("an exported class and a global variable of its name (howler's Howl)", async () => {
    const { dart, codes } = await render(
      { b: 'export class P { x: number }\nimport { P as _P } from "./b";\ndeclare global { interface P extends _P {} var P: typeof _P; }' },
      target,
    );
    expect(declaration(dart.b, "P")).toContain("x;");
    expect(dart.b).toMatch(/external \w+ get JS\$P;/);
    expect(dart.b).not.toContain("P_2");
    expect(codes).not.toContain("UNSUPPORTED_DECLARATION_GROUP");
  });

  test("the class is private, the function too", async () => {
    const { dart } = await render({ b: "export interface P { e: number }", index: 'declare class P { l: number }\ndeclare function P(x: number): P;\nexport * from "./b";' }, target);
    expect(declaration(dart.index, "P$private")).toContain("l;");
    expect(dart.index).toContain("external P$private JS$P(num x);");
  });

  test("without a clash nothing changes", async () => {
    const { dart } = await render({ b: "export interface Q { e: number }", index: 'type P = { l: number };\nexport declare function use(p: P): void;\nexport * from "./b";' }, target);
    expect(dart.index).not.toContain("private");
    expect(dart.index).toContain("external void use(P p);");
  });

  test("the next number where `P$private` is taken", async () => {
    const { dart } = await render({ b: "export interface P { e: number }\nexport interface P$private { e: number }", index: 'declare class P { l: number }\nexport * from "./b";' }, target);
    expect(declaration(dart.index, "P$private_2")).toContain("l;");
    expect(dart.index).toContain("export 'b.dart';");
  });

  test("a name kept for another type's extension", async () => {
    // three.js: a declaration file without an export list exports everything in it, so both names are public.
    const free = await render({ a: "interface S { (x: number): void }\ninterface SExtension { (x: string): void }\nexport declare const s: S, t: SExtension;" }, target);
    expect(free.dart.a).toContain("typedef SExtension = ");
    const kept = await render({ a: "interface S { x: number }\ninterface SExtension { y: number }\nexport declare const s: S, t: SExtension;\nexport {};" }, target);
    expect(declaration(kept.dart.a, "SExtension$private")).toBeDefined();
    expect(kept.dart.a).toContain("/// Private to `a.d.ts`; `SExtension` is kept for what belongs to another declaration.");
    const exported = await render({ a: "export interface S { x: number }\nexport interface SExtension { y: number }" }, target);
    expect(declaration(exported.dart.a, "SExtension")).toContain("y;");
  });

  test("what is written beside a class gives way in its own library, and a private one in a file of ambient modules", async () => {
    const beside = await render({ a: "export declare class N { toString(): string }\nexport declare class C extends N { static toString(): string }", b: "export interface C_JS$toString { p_E: number }\nexport interface CExtension { p_E: number }", index: 'export * from "./a";\nexport * from "./b";' }, target);
    expect(beside.dart.a).toContain("C_JS$toString_2(");
    expect(beside.dart.index).not.toContain("hide");
    expect(beside.codes).not.toContain("EXPORT_NOT_REACHABLE");
    const ambient = await render({ a: 'declare module "m" {\n  interface P { p_L: number }\n  export function f(p: P): void;\n  export {};\n}\ndeclare module "n" {\n  export interface P { p_E: number }\n}' }, target);
    expect(declaration(ambient.dart.a, "P")).toContain("p_E");
    expect(declaration(ambient.dart.a, "m_P")).toContain("p_L");
  });

  test.each([
    ["N", "declare namespace N { interface P { p_E: number } function f(p: P): void }"],
    ["N.I", "declare namespace N { interface P { n: number } namespace I { interface P { p_E: number } function f(p: P): void } }"],
  ])("what `export = %s` exposes has its name", async (assigned, namespace) => {
    const { dart, codes } = await render({ index: `interface P { p_L: number }\n${namespace}\nexport = ${assigned};` }, target);
    expect(declaration(dart.index, "P")).toContain("p_E");
    expect(declaration(dart.index, "P$private")).toContain("p_L");
    expect(dart.index).toContain("external void f(P p);");
    expect(codes).not.toContain("EXPORT_NOT_REACHABLE");
  });

  test("a typedef the linker made up", async () => {
    const first = await render({ index: "export declare function f<T>(k: keyof T): void;" }, target);
    const name = /^typedef (\w+) = /m.exec(first.dart.index)![1];
    const { dart } = await render({ b: `export interface ${name} { p_E: number }`, index: 'export declare function f<T>(k: keyof T): void;\nexport * from "./b";' }, target);
    expect(dart.index).toContain(`typedef ${name}_2 = `);
    expect(dart.index).toMatch(new RegExp(`external void f.*\\(${name}_2 k\\);`));
  });
});

describe("EXPORT_NOT_REACHABLE reads the finished libraries", () => {
  const symbol = (fqn: string, name: string) => [
    { fqn, facets: [{ emit: true, namespace: "type", ir: { kind: "interface", name }, origin: { filePath: fqn.split("::")[0], scopes: [], fileIsModule: true, sourceOrder: 0 } }] },
  ];
  const draft = (names: Record<string, string>, star?: string) =>
    ({
      publicNames: new Set(Object.keys(names)),
      declarations: { byName: new Map(), bySymbol: new Map(Object.entries(names).map(([name, fqn]) => [fqn, new Set([name])])) },
      aliases: new Map(),
      reExports: star ? [{ uri: "b.dart", targetFile: star }] : [],
    }) as unknown as LibraryDraft;
  const check = (own: Record<string, string>, line: string): BackendDiagnostic[] | undefined => {
    const exports = {
      namesOf: () => ({ names: new Map([["P", ["/b.d.ts::P"]]]), own: new Set(), ambient: [] }),
      keepsNames: () => true,
    };
    const symbols = new Map([["/b.d.ts::P", symbol("/b.d.ts::P", "P")], ["/a.d.ts::P", symbol("/a.d.ts::P", "P")]]);
    const drafts = new Map([["/a.d.ts", draft(own, "/b.d.ts")], ["/b.d.ts", draft({ P: "/b.d.ts::P" })]]);
    return reachabilityDiagnostics(drafts, new Map([["/a.d.ts", [line]], ["/b.d.ts", []]]), { exports, symbols } as unknown as ProgramIndex).get("/a.d.ts");
  };

  test.each([
    ["it is there", {}, "export 'b.dart';", undefined],
    ["listed", {}, "export 'b.dart' show P;", undefined],
    ["hidden", {}, "export 'b.dart' hide P;", "a.d.ts exports P, but P in its Dart library is nothing"],
    ["not in the list", {}, "export 'b.dart' show Q;", "a.d.ts exports P, but P in its Dart library is nothing"],
    ["another declaration", { P: "/a.d.ts::P" }, "export 'b.dart';", "a.d.ts exports P, but P in its Dart library is another declaration, P, of a.d.ts"],
  ])("%s", (_, own, line, message) => {
    const found = check(own as Record<string, string>, line);
    expect(found?.map((each) => each.message)).toEqual(message === undefined ? undefined : [message]);
    if (found) expect(found[0]).toMatchObject({ code: "EXPORT_NOT_REACHABLE", file: "/a.d.ts", name: "P" });
  });
});

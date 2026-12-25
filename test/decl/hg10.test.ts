import { readdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import { describe, expect, test } from "vitest";
import { generate } from "../../src/api/index";
import { createMemoryFileSystem } from "../../src/api/index";
import { Transpiler } from "../../src/transpiler";

/**
 * `package:js` rules over a whole class chain (HG-10: RC2-010, 011, 012, 014, 015, 016). The analyzer's verdict on the
 * same shapes is the Dart gate (`def_files/synthetic/hg10/`); these pin the text and the diagnostic that names it.
 */
const dart = async (...lines: string[]) => {
  const result = await Transpiler.transpileFromString(lines.join("\n"), { fileName: "/lib.d.ts", target: "package:js" });
  return { text: result.content, codes: result.errors.map((error) => error.code).sort(), messages: result.errors.map((error) => error.message) };
};

/** The declaration of `name`: the class, or its extension, to the closing brace. */
function body(text: string, name: string): string {
  const start = text.search(new RegExp(`^(abstract )?(class|extension) ${name}\\b`, "m"));
  expect(start, `no declaration of ${name}`).toBeGreaterThanOrEqual(0);
  const rest = text.slice(start);
  return rest.slice(0, rest.split("\n")[0].endsWith("{}") ? rest.indexOf("\n") : rest.indexOf("\n}") + 2);
}

const ANIMALS = ["export interface Animal { a: number }", "export interface Dog extends Animal { b: number }"];

describe("an override has the type parameters the overridden method has in the output (RC2-010)", () => {
  test("a bound the first class lost is lost by every class below, not only the next", async () => {
    const { text, codes } = await dart(
      ...ANIMALS,
      "export declare class A { f<T extends number>(x: T): T }",
      "export declare class B extends A { f<T extends Dog>(x: T): T }",
      "export declare class C extends B { f<T extends Dog>(x: T): T }",
    );
    for (const name of ["B", "C"]) {
      expect(body(text, name)).toContain("external T f<T>(covariant T x);");
      expect(body(text, name)).toContain("so T extends Dog is left out");
    }
    expect(codes).toEqual(["BOUND_WIDENED", "BOUND_WIDENED"]);
  });

  test("another bound, or none, over a kept bound takes the kept one, and says what TypeScript has", async () => {
    const { text, messages } = await dart(
      ...ANIMALS,
      "export declare class A { g<T extends Animal>(x: T): T; h<T extends Animal>(x: T): T }",
      "export declare class B extends A { g<T extends Dog>(x: T): T; h<T>(x: T): T }",
    );
    expect(body(text, "B")).toContain("external T g<T extends Animal>(covariant T x);");
    expect(body(text, "B")).toContain("external T h<T extends Animal>(covariant T x);");
    expect(messages).toEqual([
      expect.stringContaining("B: g: T extends Animal stands for T extends Dog"),
      expect.stringContaining("B: h: T extends Animal stands for T without a bound"),
    ]);
  });

  test("the same bound through a typedef is left as it is written", async () => {
    const { text, codes } = await dart(
      ...ANIMALS,
      "export type Pet = Animal;",
      "export declare class A { g<T extends Animal>(x: T): T }",
      "export declare class B extends A { g<T extends Pet>(x: T): T }",
    );
    expect(body(text, "B")).toContain("g<T extends Pet>(");
    expect(codes).toEqual([]);
  });

  test("the number of type parameters comes from the top of the chain", async () => {
    const { text } = await dart(
      "export declare class A { id<T>(x: T): T }",
      "export declare class B extends A { id(x: string): string }",
      "export declare class C extends B { id(x: string): string }",
    );
    expect(body(text, "C")).toContain(" id<T>(");
  });

  test("a supertype no override can match with the rest of the chain is left out", async () => {
    const { text, codes } = await dart(
      ...ANIMALS,
      "export declare class A { g<T extends Animal>(x: T): T }",
      "export interface I { g<T extends Dog>(x: T): T }",
      "export declare class B extends A implements I { g<T extends Dog>(x: T): T }",
    );
    expect(body(text, "B")).toContain("class B extends A {");
    expect(codes).toContain("HERITAGE_MEMBER_CONFLICT");
  });
});

describe("a type argument against its bound (RC2-011)", () => {
  const box = ["export interface Base { a: number }", "export interface Box<T extends Base> { v: T }"];

  test.each([
    ["written nullable", "Base | null"],
    ["a nullable alias", "Maybe"],
  ])("%s: the bound stands in for it", async (_, argument) => {
    const { text, codes } = await dart(...box, "export type Maybe = Base | null;", `export declare function f(b: Box<${argument}>): void;`);
    expect(text).toContain(`void f(Box<Base /* TypeScript: ${argument} */> b);`);
    expect(codes).toEqual(["BOUND_WIDENED"]);
  });

  test("a default is checked like a written argument, one that names an earlier parameter included", async () => {
    const { text, codes } = await dart(
      ...box,
      "export interface Other { b: string }",
      "export interface Like { a: number }",
      "export interface Pair<U, T extends Base = Other> { u: U; t: T }",
      "export interface Same<T extends Base, U extends Like = T> { t: T; u: U }",
      "export declare function f(p: Pair<string>): void;",
      "export declare function g(p: Same<Base>): void;",
    );
    expect(text).toContain("void f(Pair<String, Base /* TypeScript: Other */> p);");
    expect(text).toContain("void g(Same<Base, Like /* TypeScript: Base */> p);");
    expect(codes).toEqual(["BOUND_WIDENED", "BOUND_WIDENED"]);
  });

  test("an argument within its bound is written as it is, a default too", async () => {
    const { text, codes } = await dart(
      ...box,
      "export interface Kid extends Base {}",
      "export interface Pair<U, T extends Base = Kid> { u: U; t: T }",
      "export declare function f<T extends Base>(p: Pair<string>, b: Box<T>): Box<Kid> | null;",
    );
    expect(text).toContain("Box<Kid>? f<T extends Base>(Pair<String, Kid> p, Box<T> b);");
    expect(codes).toEqual([]);
  });

  test("a bound that names its own parameter", async () => {
    const { text, codes } = await dart(
      "export interface Tree<T extends Tree<T>> { kids: Tree<T>[] }",
      "export declare class Leaf implements Tree<Leaf> { kids: Tree<Leaf>[] }",
    );
    expect(text).toContain("abstract class Tree<T extends Tree<T>> {");
    expect(text).toContain("class Leaf implements Tree<Leaf> {");
    expect(codes).toEqual([]);
  });
});

describe("member kinds down the chain (RC2-012)", () => {
  test("a renamed member leaves its ancestor's kind to the classes below", async () => {
    const { text } = await dart(
      "export declare class A { foo(): void }",
      "export declare class B extends A { foo: number }",
      "export declare class C extends B { foo: string }",
      "export declare class D extends C { foo(): void }",
    );
    expect(body(text, "C")).not.toContain("foo");
    expect(body(text, "CExtension")).toContain("external String get JS$foo;");
    expect(body(text, "D")).toContain("external void foo();");
  });

  test("a rename takes a name nothing has, for a getter and its setter the same one", async () => {
    const { text } = await dart(
      "export declare class A { bar(): void; dynamic: number; JS$dynamic: string }",
      "export declare class B extends A { get bar(): number; set bar(v: number); JS$bar(): void }",
    );
    expect(body(text, "BExtension")).toContain("get JS$bar_2;");
    expect(body(text, "BExtension")).toContain("set JS$bar_2(num v);");
    expect(body(text, "AExtension")).toContain("get JS$dynamic_2;");
  });

  test("a numbered overload is renamed only when a supertype has a member of that name", async () => {
    const { text, codes, messages } = await dart(
      "export declare class A { foo: number; bar_1: number }",
      "export declare class B extends A { foo(a: number): void; foo(a: string): void; bar(a: number): void; bar(a: string): void }",
    );
    const extension = body(text, "BExtension");
    for (const name of ["foo_1", "foo_2", "JS$bar_1", "bar_2"]) expect(extension).toContain(`external void ${name}(`);
    expect(codes).toEqual(["MEMBER_KIND_CONFLICT"]);
    expect(messages[0]).toContain("which would hide it");
  });

  test("a platform supertype's member kinds reach the second level", async () => {
    const { codes } = await dart(
      "export interface Fed extends EventTarget { q: number }",
      "export interface Fed2 extends Fed { on(e: string): void }",
    );
    expect(codes).toEqual(["HERITAGE_KIND_CONFLICT"]);
  });
});

describe("a class cycle (RC2-015)", () => {
  test("its clauses are left out and reported; a class outside it keeps its own", async () => {
    const { text, codes } = await dart(
      "export declare class A extends B { x: number }",
      "export declare class B extends A { y: number }",
      "export declare class C extends A { z: number }",
    );
    expect(codes).toEqual(["HERITAGE_CYCLE", "HERITAGE_CYCLE"]);
    expect(body(text, "A")).toContain("class A {");
    expect(body(text, "B")).toContain("class B {");
    expect(body(text, "C")).toContain("class C extends A {");
  });

  test("a cycle through an implements clause keeps its extends clause", async () => {
    const { text } = await dart(
      "export declare class P extends Q { p: number }",
      "export declare class Q implements R { p: number }",
      "export interface R extends P {}",
    );
    expect(body(text, "P")).toContain("class P extends Q {");
  });
});

const run = (sources: Record<string, string>) =>
  generate({ fileSystem: createMemoryFileSystem(sources), inputs: Object.keys(sources), target: "package:js" });

describe("notes of a barrel (RC2-016)", () => {
  test("a renamed function, constant and class are reported by the barrel, once each and by their public names", async () => {
    const result = await run({
      "/a.d.ts": [
        "export interface Base { a: number }",
        "export interface Box<T extends Base> { v: T }",
        "export declare function make(b: Box<string>): void;",
        "export declare const made: Box<string>;",
        "export declare class Kept<T extends Box<string>> { v: T }",
        "export declare function fine(b: Box<Base>): void;",
      ].join("\n"),
      "/index.d.ts": 'export { make as create, made as value, Kept as Renamed, fine as same } from "./a";',
    });
    const barrel = result.files.find((file) => file.path.endsWith("index.dart"))!;
    expect(barrel.diagnostics.map((each) => each.code)).toEqual(["BOUND_WIDENED", "BOUND_WIDENED", "BOUND_WIDENED"]);
    expect(barrel.diagnostics.map((each) => each.message.split(":")[0])).toEqual(["create", "value", "Renamed"]);
  });
});

describe("a run keeps its state to itself (RC2-014, D-20)", () => {
  const program = (kind: string) => ({
    "/lib.d.ts": [
      "export declare class A { foo(): void; f<T extends number>(x: T): T }",
      `export declare class B extends A { ${kind}; f<T extends A>(x: T): T }`,
      "export declare class C extends B { foo: string }",
    ].join("\n"),
  });

  test("two generate() calls at the same time write what each writes alone", async () => {
    const [first, second] = [program("foo: number"), program("foo(): void")];
    const alone = [await run(first), await run(second)];
    const together = await Promise.all([run(first), run(second), run(first)]);
    expect(together.map((result) => result.files)).toEqual([alone[0].files, alone[1].files, alone[0].files]);
    expect(alone[0].files).not.toEqual(alone[1].files);
  });

  test("the backend has no module variable and no module-level collection that a run fills", () => {
    const directory = resolve("src/engine/emitter/packagejs");
    const found = readdirSync(directory).flatMap((name) =>
      readFileSync(join(directory, name), "utf8")
        .split("\n")
        .filter((line) => /^(export )?(let|var) /.test(line) || /^(export )?const \w+[^=]*= new (Set|Map)(<.*>)?\(\);/.test(line))
        .map((line) => `${name}: ${line}`),
    );
    expect(found).toEqual([]);
  });
});

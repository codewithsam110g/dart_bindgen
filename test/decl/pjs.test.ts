import { resolve, sep } from "path";
import { describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";

/**
 * `package:js` output on real packages (D-48, brief PJS): what each rule writes and the diagnostic that names it.
 * The analyzer's verdict on the same shapes is the Dart gate (`def_files/synthetic/pjs/`); these pin the text,
 * so a change that keeps the analyzer quiet by writing something else is seen.
 */

const generate = async (source: string, options: { target?: "package:js" } = {}) => {
  const result = await Transpiler.transpileFromString(source, { fileName: "/lib.d.ts", target: options.target ?? "package:js" });
  return { text: result.content, codes: result.errors.map((error) => error.code).sort(), messages: result.errors.map((error) => error.message) };
};

/** The declaration starting at `header`, up to its closing brace at the start of a line. */
function declarationOf(text: string, header: RegExp): string {
  const start = text.search(header);
  expect(start, `no declaration matching ${header}`).toBeGreaterThanOrEqual(0);
  const end = text.indexOf("\n}", start);
  return text.slice(start, end + 2);
}

describe("rule 3: an extension member takes no covariant", () => {
  test("a renamed member that overrides a name keeps its own types", async () => {
    const { text } = await generate(
      "export declare class A { _hidden(i: number): void }\nexport declare class B extends A { _hidden(i: number): void }",
    );
    expect(text).toContain("external void JS$_hidden(num i);");
    expect(text).not.toMatch(/extension BExtension[\s\S]*covariant/);
  });
});

describe("rule 1: one member kind per name", () => {
  test("a supertype that brings the other kind is left out, with a comment and a diagnostic", async () => {
    const { text, codes } = await generate(
      "export interface System { init?: (o: string) => void }\nexport declare class Acc implements System { init(o?: string): void }",
    );
    expect(codes).toEqual(["HERITAGE_KIND_CONFLICT"]);
    expect(text).toContain("// Heritage left out, a member is a method in one and a property in the other: implements System");
    expect(text).toMatch(/class Acc \{/);
  });

  test("a method that overrides a function-typed property keeps its own return type (I-05)", async () => {
    const { text } = await generate(
      [
        "export interface Loader { getCacheAge?: () => number | null }",
        "export declare class Base implements Loader { getCacheAge(): number | null }",
        "export declare class Fetch extends Base { getCacheAge(): number | null }",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Fetch /)).toContain("external num? getCacheAge();");
    expect(text).not.toContain("Function()? getCacheAge();");
  });

  test("the extends class cannot be left out: the member of the other kind is renamed", async () => {
    const { text, codes } = await generate(
      "export declare class P { angle(): number }\nexport declare class Anchor extends P { angle: number }",
    );
    expect(codes).toEqual(["MEMBER_KIND_CONFLICT"]);
    expect(text).toContain("// Members renamed, the class this type extends has them as the other kind: angle is JS$angle");
    expect(text).toContain('@JS("angle")');
    expect(declarationOf(text, /extension AnchorExtension/)).toContain("num get JS$angle;");
  });

  test("a platform supertype's members count: EventTarget has a getter `on`", async () => {
    const { codes } = await generate(
      "export interface Emitter { on(event: string): void }\nexport interface Fed extends Emitter, EventTarget {}",
    );
    expect(codes).toEqual(["HERITAGE_KIND_CONFLICT"]);
  });
});

describe("rule 2: heritage Dart forbids", () => {
  test("a supertype that reaches the type through Partial is left out", async () => {
    const { codes } = await generate(
      "export interface O extends Partial<S> { a?: number }\nexport declare class S implements O { a: number }",
    );
    expect(codes).toContain("HERITAGE_CYCLE");
  });

  test("one generic type with a second set of type arguments, and an implemented class that is the extended one", async () => {
    const { codes } = await generate(
      [
        "export interface Owner<T> { o: T }",
        "export interface N extends Owner<number> {}",
        "export interface Both extends N, Owner<string> {}",
        "export declare class P {}",
        "export declare class C extends P {}",
        "export interface C extends P {}",
      ].join("\n"),
    );
    expect(codes).toEqual(["HERITAGE_DUPLICATE", "HERITAGE_GENERIC_CONFLICT"]);
  });

  test("an Array supertype stays for an interface that adds no List member, and goes where it would clash", async () => {
    const kept = await generate("export interface T<X> extends Array<X> { columns: string[] }");
    expect(kept.text).toContain("abstract class T<X> implements List<X>");
    const clash = await generate("export interface T<X> extends Array<X> { length: number }");
    expect(clash.codes).toEqual(["HERITAGE_DROPPED"]);
    expect(clash.text).not.toContain("implements List");
    const concrete = await generate("export declare class K extends Array<number> { extra: number }");
    expect(concrete.codes).toEqual(["HERITAGE_DROPPED"]);
  });
});

describe("rule 4: override parameters", () => {
  test("an override accepts every position the chain's emitted forms do, a rest parameter as its expansion", async () => {
    const { text } = await generate(
      [
        "export declare class Base { run(...args: any[]): void }",
        "export declare class Mid extends Base { run(first: number, ...args: any[]): void }",
        "export declare class Leaf extends Mid { run(first: number): void }",
      ].join("\n"),
    );
    // Required by none of the chain's emitted forms, accepted with every position they accept.
    expect(declarationOf(text, /class Leaf /)).toMatch(/external void run\(\[covariant num first, covariant dynamic args1,/);
  });
});

describe("rule 5: structural-conformance edges", () => {
  test("the class stays assignable to the shape, its writable member covariant", async () => {
    const { text } = await generate(
      [
        "export interface Opts { width?: number; height?: number }",
        "export declare class Box { width: number; height: number; depth: number }",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Box /)).toContain("class Box implements Opts {");
    expect(declarationOf(text, /class Box /)).toContain("set width(covariant num value);");
  });

  test("an edge whose differing member a superclass owns without `covariant` is left out and counted", async () => {
    const { codes } = await generate(
      [
        "export interface Tagged { width?: number; tag?: string }",
        "export declare class Plain { width: number; unrelated: boolean }",
        "export declare class Labelled extends Plain { tag: string }",
      ].join("\n"),
    );
    expect(codes).toEqual(["HERITAGE_SHAPE_DROPPED"]);
  });
});

describe("rule 6: bounds", () => {
  const source = [
    "export interface Base { x: number }",
    "export type Alias = Base;",
    "export interface WithAlias extends Alias { y: number }",
    "export declare class Bounded<O extends Alias> { o: O }",
    "export declare class Fine extends Bounded<WithAlias> {}",
    "export declare class Wide extends Bounded<string | number> {}",
  ].join("\n");

  test("a heritage written as an alias is the type the alias names", async () => {
    const { text } = await generate(source);
    expect(text).toContain("abstract class WithAlias implements Base {");
    expect(text).toContain("class Fine extends Bounded<WithAlias> {");
  });

  test("an argument Dart cannot prove within the bound is the bound, said in a comment and a diagnostic", async () => {
    const { text, codes } = await generate(source);
    expect(text).toContain("class Wide extends Bounded<Alias /* TypeScript: string | number */> {");
    expect(codes).toEqual(["BOUND_WIDENED"]);
  });

  test("an enum bound is a comment, and an argument is not widened to it", async () => {
    const { text, codes } = await generate(
      [
        "export declare enum Option { a, b }",
        "export interface Slot<K extends Option, V> { k: K; v: V }",
        "export interface Holder { slot: Slot<Option.a, string> }",
      ].join("\n"),
    );
    expect(text).toContain("abstract class Slot<K /* extends Option */, V>");
    expect(codes).toEqual([]);
  });

  test("a clause written without type arguments is raw: its members are checked against its bounds, not its defaults", async () => {
    const { text } = await generate(
      [
        "export declare class System<I = null> { init?: (options: I) => void }",
        "export declare class Impl implements System { init?: null }",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Impl /)).toContain("external void Function(dynamic)? get init;");
  });
});

describe("rule 8: minted typedefs", () => {
  test("a type another library borrows imports the typedef from the library that wrote it", async () => {
    const files = ["a", "b"].map((name) => resolve(`def_files/synthetic/pjs/leak/${name}.d.ts`));
    const report = await new Transpiler({ files, target: "package:js" }).render();
    // The facade names each output with the platform's separators; the suffix
    // reads them core-style, `/` (I-12).
    const named = (suffix: string) =>
      [...report.files.values()].find((file) => file.outputPath.split(sep).join("/").endsWith(suffix))!;
    expect(named("/a.dart").content).toContain("typedef TExtendsA12 = dynamic;");
    // `b` writes the default type argument of `Box`, the typedef `a` minted for its conditional type.
    expect(named("/b.dart").content).toMatch(/import 'a\.dart' show [^;]*\bTExtendsA12\b[^;]*;/);
    expect(named("/b.dart").content).not.toContain("typedef TExtendsA12");
  });
});

describe("rule 9: members a supertype requires", () => {
  test("a class restates the plain name of an overloaded method its numbered members do not provide", async () => {
    const { text } = await generate(
      [
        "export interface Source { subscribe(o: string): void }",
        "export declare class Obs implements Source { subscribe(o?: string): void; subscribe(a?: number, b?: number): void }",
      ].join("\n"),
    );
    const obs = declarationOf(text, /class Obs /);
    // Once, in the class: what the interface requires. The overloads are `subscribe_1` and `subscribe_2` in the extension.
    expect(obs.match(/external void subscribe\(/g)).toHaveLength(1);
    expect(obs).toContain("external void subscribe(String o);");
    expect(declarationOf(text, /extension ObsExtension/)).toContain("subscribe_1(");
  });

  test("a farther writable property's setter is not hidden by a nearer read-only one", async () => {
    const { text } = await generate(
      [
        "export interface W { v: number }",
        "export interface R extends W { readonly v: number }",
        "export declare class B implements R {}",
      ].join("\n"),
    );
    expect(declarationOf(text, /class B /)).toContain("set v(num value);");
  });

  test("a member a superclass types dynamic is restated with the supertype's type", async () => {
    const { text } = await generate(
      [
        "export interface I { readonly canBundle: boolean }",
        // No annotation and no initializer: the member stays `any`, so the
        // restatement is still needed. An initializer gives the member the
        // checker's type (I-04), which the next test pins.
        "export declare class V { readonly canBundle; }",
        "export declare class R extends V implements I {}",
      ].join("\n"),
    );
    expect(declarationOf(text, /class V /)).toContain("external dynamic get canBundle;");
    expect(declarationOf(text, /class R /)).toContain("external bool get canBundle;");
  });

  test("a member the checker types is not restated: its own type satisfies the supertype (I-04)", async () => {
    const { text } = await generate(
      [
        "export interface I { readonly canBundle: boolean }",
        "export declare class V { readonly canBundle = true }",
        "export declare class R extends V implements I {}",
      ].join("\n"),
    );
    expect(declarationOf(text, /class V /)).toContain("external bool get canBundle;");
    expect(declarationOf(text, /class R /)).not.toContain("canBundle");
  });

  test("a getter below its inherited setter's type gets a partner setter of the getter's type", async () => {
    const { text } = await generate(
      [
        "export type Text = string | number;",
        "export declare abstract class A { get text(): string; set text(v: Text) }",
        "export declare class H extends A { get text(): string }",
      ].join("\n"),
    );
    expect(declarationOf(text, /class H /)).toContain("external String get text;");
  });

  test("two supertypes whose members Dart cannot unify are not both kept", async () => {
    const { codes } = await generate(
      [
        "export interface F { m(x: string): F }",
        "export interface S { m(x: number): S }",
        "export interface J extends F, S {}",
      ].join("\n"),
    );
    expect(codes).toEqual(["HERITAGE_MEMBER_CONFLICT"]);
  });
});

describe("rule 10: names", () => {
  test("an instance member named dynamic is JS$dynamic", async () => {
    const { text } = await generate("export declare class T { dynamic: boolean; readonly isTexture: any }");
    expect(text).toContain("JS$dynamic");
    expect(text).toContain('@JS("dynamic")');
    expect(declarationOf(text, /class T /)).toContain("external dynamic get isTexture;");
  });
});

/**
 * D-49 point 8: where PJS gives a member a type other than the one TypeScript declared, a doc comment says what
 * TypeScript declared and which overridden member decided otherwise. A correction the chain made before PJS
 * (D-24) is unchanged output and stays unnoted.
 */
describe("a member whose type is not the declared one says so", () => {
  const note = (text: string) => text.split("\n").filter((line) => line.trimStart().startsWith("/// TypeScript"));

  test("an optional member over a required one is non-null, and the comment gives what was declared", async () => {
    const { text } = await generate(
      "export declare class Parent { width: number }\nexport declare class Child extends Parent { width?: number }",
    );
    const child = declarationOf(text, /class Child /);
    expect(child).toContain(
      "  /// TypeScript: `width?: number`; non-null here because the overridden member `Parent.width` is.\n  external num get width;",
    );
    expect(child).toContain("external set width(covariant num value);");
  });

  test("a type taken from a supertype that only PJS resolves (a Partial) is noted", async () => {
    const { text } = await generate(
      [
        "export interface Base { b: number }",
        "export interface Other { o: string }",
        "export declare class Source { v: Base }",
        "export interface Options extends Partial<Source> { v: Other }",
      ].join("\n"),
    );
    expect(note(declarationOf(text, /class Options /))).toEqual([
      "  /// TypeScript: `v: Other`; `Base` here because the overridden member `Source.v` is.",
    ]);
  });

  test("a parameter that is required in TypeScript and optional here, and a getter that gives way to its setter's type, are noted", async () => {
    const { text } = await generate(
      [
        "export declare class Base { run(...args: any[]): void }",
        "export declare class Mid extends Base { run(first: number, ...args: any[]): void }",
        "export declare class Leaf extends Mid { run(first: number): void }",
        "export interface PointData { x: number }",
        "export declare class Observable { y: number }",
        "export declare class Holder { get position(): Observable; set position(value: PointData) }",
      ].join("\n"),
    );
    expect(note(declarationOf(text, /class Leaf /))).toEqual([
      "  /// TypeScript parameter `first` is required; optional here because the overridden member `Base.run` requires fewer parameters.",
    ]);
    expect(note(declarationOf(text, /class Holder /))).toEqual([
      "  /// TypeScript: `set position(value: PointData)`; `Observable` here because Dart needs the getter's type to be a subtype of its setter's.",
    ]);
  });

  test("a correction the chain already made before PJS gets no comment: the output is unchanged", async () => {
    const { text } = await generate(
      [
        "export interface Base { b: number }",
        "export interface Other { o: string }",
        "export declare class Parent { label: string; m(a: number, b: number): Base }",
        "export declare class Child extends Parent { label: Other; m(a: number): Other }",
      ].join("\n"),
    );
    const child = declarationOf(text, /class Child /);
    expect(child).toContain("external String get label;");
    expect(child).toContain("external Base m(covariant num a, [covariant num b]);");
    expect(note(child)).toEqual([]);
  });
});

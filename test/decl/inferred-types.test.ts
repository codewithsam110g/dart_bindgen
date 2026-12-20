import { describe, expect, test } from "vitest";
import * as ts from "ts-morph";
import { Transpiler } from "../../src/transpiler";
import { parseClass } from "../../src/engine/parser/class";
import { TypeKind, UnsupportedReason } from "../../src/ir/type";

/**
 * I-04: a declaration written with an initializer instead of a type annotation
 * (`readonly canBundle = true;`, `declare const LIMIT = 10;`,
 * `readonly kind = Kind.A;`) takes the type the TypeScript checker gives it —
 * lowered through the same shapes a written type gets — instead of the bare
 * `dynamic` (package:js) / `JSAny?` (js_interop) D-10 forbids. The analyzer's
 * verdict on the same shapes is the Dart gate (`def_files/synthetic/i04/`);
 * these pin the types, so a change that keeps the analyzer quiet by writing
 * something else is seen.
 */

const generate = async (source: string, target: "package:js" | "js_interop") => {
  const result = await Transpiler.transpileFromString(source, {
    fileName: "/lib.d.ts",
    target,
  });
  expect(result.errors).toEqual([]);
  return result.content;
};

describe("the checker's type of an initializer, end to end", () => {
  const shapes: [string, string, string][] = [
    ["a boolean literal", "export declare class W { readonly canBundle = true; }", "external bool get canBundle;"],
    ["a string literal", 'export declare class W { readonly label = "widget"; }', "external String get label;"],
    ["a number literal", "export declare class W { readonly count = 10; }", "external num get count;"],
    ["a negative number", "export declare class W { readonly delta = -5; }", "external num get delta;"],
    // An enum member's type is its enum, and an enum reference lowers to the
    // enum's value type — exactly what a written `kind: Kind` gets. A string
    // enum proves the reference resolved to the enum rather than degrading.
    ["an enum member", "export enum Kind { A }\nexport declare class W { readonly kind = Kind.A; }", "external num get kind;"],
    ["a string enum member", 'export enum StrKind { A = "a" }\nexport declare class W { readonly kind = StrKind.A; }', "external String get kind;"],
  ];

  for (const [name, source, expected] of shapes) {
    test(`${name} on an instance property, package:js`, async () => {
      expect(await generate(source, "package:js")).toContain(expected);
    });

    test(`${name} on an instance property, js_interop`, async () => {
      expect(await generate(source, "js_interop")).toContain(expected);
    });
  }

  test("a static readonly property keeps its type, both targets", async () => {
    const source = 'export declare class W { static readonly VERSION = "1.0"; }';
    expect(await generate(source, "package:js")).toContain("external static String get VERSION;");
    expect(await generate(source, "js_interop")).toContain("external static String get VERSION;");
  });

  test("a member overriding a supertype's boolean member keeps the checker's type, both targets", async () => {
    // pixi.js's INVALID_IMPLEMENTATION_OVERRIDE case: a supertype declares the
    // member `boolean`, the class initializes it with a literal.
    const source = [
      "export interface Flag { readonly canBundle: boolean }",
      "export declare class Base implements Flag { readonly canBundle = true; }",
    ].join("\n");
    expect(await generate(source, "package:js")).toContain("external bool get canBundle;");
    expect(await generate(source, "js_interop")).toContain("external bool get canBundle;");
  });

  test("a declare const keeps its literal type, exported or not, both targets", async () => {
    const source = 'export declare const LIMIT = 10;\ndeclare const internal = "x";';
    const pjs = await generate(source, "package:js");
    expect(pjs).toContain("external num get LIMIT;");
    expect(pjs).toContain("external String get internal;");
    const jsi = await generate(source, "js_interop");
    expect(jsi).toContain("external num get LIMIT;");
    expect(jsi).toContain("external String get internal;");
  });

  test("a declare let/var widens to the base type the checker gives, both targets", async () => {
    // TypeScript widens a mutable declaration's initializer: `let x = 1` is
    // `number`, not `1`. The checker's answer is the contract (D-08).
    const source = "export declare let widened = 1;\nexport declare var alsoWidened = \"v\";";
    const pjs = await generate(source, "package:js");
    expect(pjs).toContain("external num get widened;");
    expect(pjs).toContain("external set widened(num value);");
    expect(pjs).toContain("external String get alsoWidened;");
    const jsi = await generate(source, "js_interop");
    expect(jsi).toContain("external num get widened;");
    expect(jsi).toContain("external String get alsoWidened;");
  });

  test("a parameter with a default takes the checker's type, both targets", async () => {
    const source = 'export declare function scale(factor = 2, label = "x"): void;';
    expect(await generate(source, "package:js")).toContain("external void scale([num factor, String label]);");
    expect(await generate(source, "js_interop")).toContain("external void scale([num? factor, String? label]);");
  });

  test("a bigint initializer keeps its value, both targets", async () => {
    const source = "declare const G = 10n;";
    const pjs = await generate(source, "package:js");
    expect(pjs).toContain("JSBigInt");
    expect(pjs).not.toContain("external dynamic get G;");
    expect(await generate(source, "js_interop")).toContain("JSBigInt");
  });

  test("a type the mapping cannot express degrades to a named typedef, never bare dynamic", async () => {
    // An object-literal initializer (TypeScript rejects it in an ambient
    // context, but the pipeline parses it): the checker's anonymous object has
    // no Dart spelling, so it must land on a documented typedef (D-09, D-10).
    const source = "export declare const config = { a: 1 };";
    const pjs = await generate(source, "package:js");
    const typedef = pjs.match(/typedef ([A-Za-z_$][\w$]*) = dynamic;/);
    expect(typedef, pjs).not.toBeNull();
    expect(pjs).toMatch(/Unrepresentable in Dart:/);
    expect(pjs).toContain(`external ${typedef![1]} get config;`);
    expect(pjs).not.toContain("external dynamic get config;");
    const jsi = await generate(source, "js_interop");
    expect(jsi).toMatch(/typedef [A-Za-z_$][\w$]* = /);
    expect(jsi).not.toContain("external JSAny? get config;");
  });

  test("a destructured parameter with defaults degrades to a named typedef, not bare dynamic", async () => {
    const source = "export declare function x({p = null, d = false} = {}): void;";
    const pjs = await generate(source, "package:js");
    const typedef = pjs.match(/typedef ([A-Za-z_$][\w$]*) = dynamic;/);
    expect(typedef, pjs).not.toBeNull();
    expect(pjs).toContain(`[${typedef![1]} p_d]`);
    expect(pjs).not.toContain("[dynamic p_d]");
  });

  test("a declaration with neither annotation nor initializer stays what it is today", async () => {
    const source = "export declare class W { plain; }";
    expect(await generate(source, "package:js")).toContain("external dynamic get plain;");
    expect(await generate(source, "js_interop")).toContain("external JSAny? get plain;");
  });
});

describe("the checker's type of an initializer, in the IR", () => {
  const project = new ts.Project({ compilerOptions: { target: ts.ScriptTarget.ESNext } });
  let counter = 0;
  const propertyTypeOf = (source: string) => {
    const file = project.createSourceFile(`__i04_${counter++}.d.ts`, source, {
      overwrite: true,
    });
    const declaration = file.getClassOrThrow("W");
    return parseClass(declaration).properties[0].type;
  };

  test("literals keep their value and kind, the way a written literal does", () => {
    expect(propertyTypeOf("export declare class W { readonly flag = true; }")).toMatchObject({
      kind: TypeKind.BooleanLiteral,
      literalValue: true,
      isNullable: false,
    });
    expect(propertyTypeOf("export declare class W { readonly n = 10; }")).toMatchObject({
      kind: TypeKind.NumberLiteral,
      literalValue: 10,
    });
    expect(propertyTypeOf("export declare class W { readonly s = \"x\"; }")).toMatchObject({
      kind: TypeKind.StringLiteral,
      literalValue: "x",
    });
    expect(propertyTypeOf("export declare class W { readonly big = 10n; }")).toMatchObject({
      kind: TypeKind.BigInt,
      literalValue: 10n,
    });
  });

  test("an enum member is a linkable reference to its enum", () => {
    const type = propertyTypeOf(
      "export enum Kind { A, B }\nexport declare class W { readonly kind = Kind.A; }",
    );
    expect(type.kind).toBe(TypeKind.TypeReference);
    expect(type.name).toBe("Kind");
    expect(type.reference?.writtenName).toBe("Kind");
    expect(type.reference?.lookup.kind).toBe("checker");
  });

  test("a string enum member is its enum too, not a bare string literal", () => {
    // A string member reads `isStringLiteral()` to the checker's predicates;
    // the symbol's declaration is what makes it the enum (I-04).
    const type = propertyTypeOf(
      'export enum StrKind { A = "a" }\nexport declare class W { readonly kind = StrKind.A; }',
    );
    expect(type.kind).toBe(TypeKind.TypeReference);
    expect(type.name).toBe("StrKind");
    expect(type.reference?.writtenName).toBe("StrKind");
    expect(type.reference?.lookup.kind).toBe("checker");
  });

  test("an unmappable checker type is Unsupported with a reason, never Any", () => {
    const type = propertyTypeOf("export declare class W { readonly config = { a: 1 }; }");
    expect(type.kind).toBe(TypeKind.Unsupported);
    expect(type.unsupportedReason).toBe(UnsupportedReason.Inferred);
    expect(type.originalText).toBeDefined();
  });
});
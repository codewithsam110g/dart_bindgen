import * as ts from "ts-morph";
import { IRReferenceTarget, IRType, Nullish, TypeKind, UnsupportedReason } from "@ir/type";
import { ParseContext } from "@parser/context";
import { sourceLocationOf } from "@parser/metadata";
import { parseType } from "./type";
import { combineNullish } from "./keywords";
import { referenceOfSymbol } from "./typeRefernce";

/**
 * A declaration whose type is either written as an annotation or taken from an
 * initializer: a class property (`readonly canBundle = true;`), a variable
 * (`declare const LIMIT = 10;`) or a parameter (`function f(a = 1)`).
 */
export interface InferredDeclaration extends ts.Node {
  getTypeNode(): ts.TypeNode | undefined;
  getType(): ts.Type;
  getInitializer(): ts.Expression | undefined;
}

/**
 * The type of one declaration (I-04): the annotation when it has one; otherwise,
 * for a declaration written with an initializer instead of an annotation, the
 * type the TypeScript checker gives it — lowered through the same IR shapes a
 * written type gets, the way `handleTypeQuery` asks the checker for `typeof x`.
 * The initializer expression is never read or evaluated (D-08): the checker's
 * answer is the only source. A declaration with neither annotation nor
 * initializer stays what it is today — an unannotated declaration is `any`.
 */
export function parseDeclaredType(
  declaration: InferredDeclaration,
  depth: number,
  context: ParseContext,
): IRType {
  const typeNode = declaration.getTypeNode();
  if (typeNode !== undefined) return parseType(typeNode, depth, context);
  if (declaration.getInitializer() === undefined) {
    return parseType(undefined, depth, context);
  }
  return parseInferredType(declaration);
}

/**
 * The checker's type of a declaration's initializer, lowered the way a written
 * type is: literals keep their value and kind (`true` a boolean literal, `"x"`
 * a string literal, `10` a number literal, `10n` a bigint), primitives keep
 * their kind, and an enum member becomes a linkable reference to its enum. A
 * type with no Dart representation degrades to a named typedef with a
 * diagnostic, never a bare `dynamic` (D-09, D-10).
 */
function parseInferredType(declaration: InferredDeclaration): IRType {
  let resolved: ts.Type;
  try {
    resolved = declaration.getType();
  } catch {
    // Not the unresolved-reference path — that comes back as `any` and is
    // mapped below. This is here only so a checker crash degrades one node
    // instead of taking down a whole-corpus run, which the stress tier asserts
    // never happens (the same guard `handleTypeQuery` keeps).
    return unsupportedOf(
      oneLine(declaration.getInitializer()?.getText() ?? ""),
    );
  }

  const result = lower(resolved, isOptionalMember(declaration));
  result.loc = sourceLocationOf(declaration);
  return result;
}

function isOptionalMember(declaration: InferredDeclaration): boolean {
  return ts.Node.isPropertyDeclaration(declaration) && declaration.hasQuestionToken();
}

/**
 * `T | null` and `T | undefined` lower as the written union does: `T`, marked
 * nullable. The `undefined` that `?` adds under `strictNullChecks` is what the
 * member's optional flag already says, so it marks nothing.
 */
function lower(resolved: ts.Type, optional: boolean): IRType {
  const members = resolved.isUnion() ? resolved.getUnionTypes() : [];
  if (members.some((member) => member.isNull() || member.isUndefined())) {
    const nullable = members.some((member) => member.isNull() || (member.isUndefined() && !optional));
    if (members.every((member) => member.isNull() || member.isUndefined())) {
      return { kind: TypeKind.Any, name: TypeKind.Any, isNullable: true };
    }
    const value = lower(resolved.getNonNullableType(), false);
    // The text of a type with no Dart form stays the whole union's.
    if (value.kind === TypeKind.Unsupported) return unsupportedOf(oneLine(resolved.getText()));
    const nullish = members
      .filter((member) => member.isNull() || (member.isUndefined() && !optional))
      .map((member): Nullish => (member.isNull() ? "null" : "undefined"))
      .reduce(combineNullish, value.nullish);
    return { ...value, isNullable: value.isNullable || nullable, ...(nullish ? { nullish } : {}) };
  }
  return (
    enumReferenceOf(resolved) ??
    literalOf(resolved) ??
    primitiveOf(resolved) ??
    unsupportedOf(oneLine(resolved.getText()))
  );
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function literalOf(resolved: ts.Type): IRType | undefined {
  if (resolved.isNumberLiteral()) {
    return {
      kind: TypeKind.NumberLiteral,
      name: TypeKind.NumberLiteral,
      literalValue: resolved.getLiteralValue() as number,
      isNullable: false,
    };
  }

  if (resolved.isStringLiteral()) {
    return {
      kind: TypeKind.StringLiteral,
      name: TypeKind.StringLiteral,
      literalValue: resolved.getLiteralValue() as string,
      isNullable: false,
    };
  }

  // Boolean literal types carry no literal value in the checker API; the type
  // *is* `true` or `false` — the same reading `handleTypeQuery` uses.
  if (resolved.isBooleanLiteral()) {
    return {
      kind: TypeKind.BooleanLiteral,
      name: TypeKind.BooleanLiteral,
      literalValue: resolved.getText() === "true",
      isNullable: false,
    };
  }

  if (resolved.isBigIntLiteral()) {
    // The checker's bigint value is a pseudo-bigint; a written `10n` parses to
    // a native one (`handleLiteralType`), and the IR carries native values.
    const value = resolved.getLiteralValue() as ts.ts.PseudoBigInt;
    const magnitude = BigInt(value.base10Value);
    return {
      kind: TypeKind.BigInt,
      name: TypeKind.BigInt,
      literalValue: value.negative ? -magnitude : magnitude,
      isNullable: false,
    };
  }

  return undefined;
}

function primitiveOf(resolved: ts.Type): IRType | undefined {
  if (resolved.isNumber()) {
    return { kind: TypeKind.Number, name: TypeKind.Number, isNullable: false };
  }
  if (resolved.isString()) {
    return { kind: TypeKind.String, name: TypeKind.String, isNullable: false };
  }
  if (resolved.isBoolean()) {
    return { kind: TypeKind.Boolean, name: TypeKind.Boolean, isNullable: false };
  }
  if (resolved.getFlags() & ts.ts.TypeFlags.BigInt) {
    return { kind: TypeKind.BigInt, name: TypeKind.BigInt, isNullable: false };
  }
  if (resolved.isNull() || resolved.isUndefined()) {
    return { kind: TypeKind.Undefined, name: TypeKind.Undefined, isNullable: true };
  }
  // The checker answers `any` for a name it cannot resolve and for an
  // unresolved initializer; a written `any` or `unknown` maps to `Any`, so
  // this does too — the same mapping a written type gets.
  if (resolved.isAny() || resolved.isUnknown()) {
    return { kind: TypeKind.Any, name: TypeKind.Any, isNullable: false };
  }
  return undefined;
}

/**
 * An enum member's type — `readonly kind = Kind.A;` — becomes a reference to
 * its enum: in Dart a member is a static of the enum's type, and the IR
 * reference links like any written `Kind` does. The member is recognised by
 * its symbol's declaration, not by the type's flags: a numeric member reads
 * `isEnum()`, while a string member also reads as a string literal, and both
 * must become the enum. `declare let` widens a numeric member to the enum
 * itself; both arrive here through the same walk.
 */
function enumReferenceOf(resolved: ts.Type): IRType | undefined {
  const symbol = resolved.getSymbol();
  const declaration = symbol?.getValueDeclaration() ?? symbol?.getDeclarations()[0];
  const enumDeclaration =
    declaration && ts.Node.isEnumMember(declaration)
      ? declaration.getParent()
      : declaration;
  if (!enumDeclaration || !ts.Node.isEnumDeclaration(enumDeclaration)) {
    return undefined;
  }
  const enumSymbol = enumDeclaration.getSymbol();
  if (!enumSymbol) return undefined;

  const name = enumDeclaration.getName();
  const { reference, host } = referenceOfSymbol(
    enumSymbol,
    name,
    (): IRReferenceTarget => ({
      writtenName: name,
      lookup: {
        kind: "syntax",
        pseudoFQN: `${enumDeclaration.getSourceFile().getFilePath()}::${name}`,
      },
    }),
  );
  if (!reference && !host) return undefined;
  return {
    kind: TypeKind.TypeReference,
    name,
    isNullable: false,
    genericArgs: [],
    ...(reference ? { reference } : {}),
    ...(host ? { host } : {}),
  };
}

/**
 * The degradation for a checker type with no Dart representation: the same
 * named typedef a written construct gets (`makeUnsupported`), with the
 * checker's answer as the visible origin. `classifyUnsupported` does not apply
 * — there is no `SyntaxKind` here, the construct is legal declaration syntax.
 */
function unsupportedOf(originalText: string): IRType {
  return {
    kind: TypeKind.Unsupported,
    name: TypeKind.Unsupported,
    isNullable: false,
    originalText,
    unsupportedReason: UnsupportedReason.Inferred,
  };
}
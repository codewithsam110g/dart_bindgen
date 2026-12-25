import * as ts from "ts-morph";
import { Nullish } from "@ir/type";

/**
 * Keyword predicates shared by the union and intersection handlers.
 *
 * They dispatch on `SyntaxKind`, never on rendered source text (`T-08`).
 * Comparing `getText()` is what every other handler avoids, and it breaks on
 * anything the printer does not normalise — a comment inside the node, an alias
 * shadowing the keyword, unusual whitespace.
 */

/**
 * `null` or `undefined` in type position.
 *
 * Note the asymmetry: `undefined` is an `UndefinedKeyword`, but `null` is a
 * `LiteralType` wrapping a `NullKeyword`, which is why a bare `NullKeyword`
 * case never fires (`T-07`).
 */
export function isNullOrUndefined(node: ts.TypeNode): boolean {
  if (node.getKind() === ts.SyntaxKind.UndefinedKeyword) return true;

  if (node.getKind() === ts.SyntaxKind.LiteralType) {
    return (
      (node as ts.LiteralTypeNode).getLiteral().getKind() ===
      ts.SyntaxKind.NullKeyword
    );
  }

  return false;
}

export function isNever(node: ts.TypeNode): boolean {
  return node.getKind() === ts.SyntaxKind.NeverKeyword;
}

export function isVoid(node: ts.TypeNode): boolean {
  return node.getKind() === ts.SyntaxKind.VoidKeyword;
}

/** What two parts of a type add between them. */
export function combineNullish(a: Nullish | undefined, b: Nullish | undefined): Nullish | undefined {
  if (a === undefined || a === b) return b;
  return b === undefined ? a : "both";
}

/** What the written members of a union add to the others. */
export function nullishOf(nodes: readonly ts.TypeNode[]): Nullish | undefined {
  return nodes
    .filter(isNullOrUndefined)
    .map((node): Nullish => (node.getKind() === ts.SyntaxKind.UndefinedKeyword ? "undefined" : "null"))
    .reduce<Nullish | undefined>(combineNullish, undefined);
}

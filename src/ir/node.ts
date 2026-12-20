export interface IRSourceLocation {
  file: string;
  line: number;
  column: number;
}

/** Metadata shared by parsed declarations, members and type nodes. */
export interface IRNode {
  /** Synthetic linker/parser nodes may not have a direct source location. */
  loc?: IRSourceLocation;
  /** Original TypeScript JSDoc text. Backend-specific conversion happens later. */
  jsDoc?: string;
}

/** Source and target-language identities carried without rewriting source IR. */
export interface IRBindingName {
  /** Name exactly as written in the TypeScript declaration (quotes and escapes included). */
  name: string;
  /** Dart-visible identifier assigned by the semantic layer. */
  dartName?: string;
  /**
   * The exact JavaScript property key, retained when the Dart name changes. A
   * member whose name is quoted or numeric carries the key the syntax tree
   * decodes (`"q\"t"` is `q"t`, `0x10` is `"16"`), set by the parser; any
   * other name's key is `name`, filled in by the semantic layer.
   */
  jsName?: string;
  /**
   * The Dart name an overload member's `dart:js_interop` name builds on (RS-32):
   * the name `dartName` carries without its overload number. Stored by the
   * semantic layer on every member of an overloaded top-level function or of a
   * class/interface method group, because recovering it by splitting an
   * identifier is forbidden (D-11) and the number may not be the name's last
   * segment. The `dart:js_interop` backend appends a distinguishing literal's
   * key to it; the `package:js` backend never reads it (its output keeps
   * `dartName`).
   */
  overloadBase?: string;
}

export type IRVisibility = "public" | "protected" | "private";

export type IRExportKind = "none" | "named" | "default";

export interface IRDeclarationModifiers {
  exportKind: IRExportKind;
  /** Whether the declaration itself contains the `declare` keyword. */
  isDeclare: boolean;
  /** Whether TypeScript treats the declaration as ambient, including parents. */
  isAmbient: boolean;
  /**
   * `export default class {}` / `export default function () {}` — the source
   * declaration has no name (`P-15`). The IR `name` is the stable internal
   * `default`; no JavaScript property of that spelling exists, so backends
   * must not bind one.
   */
  isAnonymousDefault?: boolean;
}

import { SymbolFacet } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { IRClass } from "@ir/class";
import { IRDeclKind } from "@ir/declaration";
import { IRFunction } from "@ir/function";
import { IRInterface, IRMethod } from "@ir/interface";
import { IRBindingName } from "@ir/node";
import { IRParameter } from "@ir/signature";
import { IRType, TypeKind } from "@ir/type";
import { IRTypeAlias } from "@ir/typealias";
import { DART_RESERVED_WORDS } from "@engine/semantic/keywords";
import { generatedCompanionNames } from "@engine/semantic/names";
import { dartName } from "../packagejs/declarations";
import type { ProgramIndex } from "../packagejs/program";
import { isCallableOnly } from "../packagejs/typedefs";
import type { JsEmitContext } from "./types";

/**
 * Literal-keyed overload naming for `dart:js_interop` output (RS-32, the OVL
 * brief). In one overload group — one owner, one JavaScript name: a top-level
 * function, an instance or static method group — the first parameter position
 * where the overloads' single string-literal types tell at least two of them
 * apart keys the overloads whose parameter there is a single string literal: each is named
 * `<base>_<key>`, `<base>` the name the semantic layer stored on the member
 * (`overloadBase`; never split off an identifier, D-11) and `<key>` the
 * literal as a lowerCamelCase Dart identifier. A union of literals does not
 * key. Every other overload keeps today's numbered name, and the `package:js`
 * backend never reads any of this (D-44, D-48 rule 11).
 *
 * Fallback (policy rule 4): a key that is empty, not an identifier after
 * conversion, or a Dart reserved word falls back, and so does every overload
 * involved when a candidate name would equal another name of the type — its
 * own name, another literal's key, another member, or an inherited or restated member
 * (D-50). One exception keeps hierarchies consistent (policy rule 5): an
 * inherited name under the same JavaScript key is the type redeclaring that
 * group, so the same name is the point, not a collision.
 */

type Declaration = IRClass | IRInterface;

const WRAPPERS: ReadonlySet<string> = new Set(["Partial", "Required", "Readonly"]);

/** The Dart name a member is written with here: its keyed name when it has one. */
export function resolveMemberName(member: IRBindingName, context: JsEmitContext): string {
  return context.overloads?.nameOf(member, context) ?? dartName(member);
}

/** A parameter's type as a single string literal, following type aliases the way the pipeline resolves them. */
function literalAt(parameter: IRParameter | undefined, index: ProgramIndex, seen: Set<string>): string | undefined {
  if (!parameter || parameter.isRest) return undefined;
  return literalOf(parameter.type, index, seen);
}

function literalOf(type: IRType, index: ProgramIndex, seen: Set<string>): string | undefined {
  if (type.kind === TypeKind.StringLiteral) {
    return typeof type.literalValue === "string" ? type.literalValue : undefined;
  }
  if (type.kind === TypeKind.TypeReference) {
    const fqn = type.reference?.resolvedFQN;
    if (!fqn || seen.has(fqn)) return undefined;
    const target = index.typeTarget(fqn);
    if (target?.kind !== "type") return undefined;
    const ir = target.facet.ir;
    if (ir.kind !== IRDeclKind.TypeAlias) return undefined;
    seen.add(fqn);
    return literalOf((ir as IRTypeAlias).type, index, seen);
  }
  return undefined;
}

/**
 * The literal of every overload of one parameter position, at the first
 * position that holds two different ones; `undefined` when no position
 * qualifies. Overloads that all share a literal there (`kind: "ev"`) are not
 * told apart by it, so the next position is tried (RC2-018). A member without the position's parameter holds `undefined`.
 */
function keyLiterals(
  signatures: readonly { parameters: readonly IRParameter[] }[],
  index: ProgramIndex,
): (string | undefined)[] | undefined {
  const width = Math.max(...signatures.map((signature) => signature.parameters.length));
  for (let position = 0; position < width; position++) {
    const literals = signatures.map((signature) =>
      literalAt(signature.parameters[position], index, new Set()),
    );
    if (new Set(literals.filter((literal) => literal !== undefined)).size >= 2) return literals;
  }
  return undefined;
}

/** The literal as a lowerCamelCase Dart identifier, or `undefined` when it is not one. */
function camelKey(literal: string): string | undefined {
  const parts = literal.split(/[^A-Za-z0-9]+/).filter((part) => part.length > 0);
  if (parts.length === 0) return undefined;
  const key = parts
    .map((part, position) =>
      position === 0 ? part[0].toLowerCase() + part.slice(1) : part[0].toUpperCase() + part.slice(1),
    )
    .join("");
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(key)) return undefined;
  if (DART_RESERVED_WORDS.has(key)) return undefined;
  return key;
}

/**
 * The key of one overload group's members, before the type-level collision
 * checks: `undefined` per member when it does not key. Two literals
 * converting to one key fall back together (rule 4, "another literal's key").
 */
function groupKeys(
  members: readonly { parameters: readonly IRParameter[]; overloadBase?: string }[],
  index: ProgramIndex,
): (string | undefined)[] {
  const literals = keyLiterals(members, index);
  if (!literals) return members.map(() => undefined);
  const counts = new Map<string, number>();
  for (const literal of literals) {
    const key = literal === undefined ? undefined : camelKey(literal);
    if (key !== undefined) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return members.map((member, position) => {
    if (member.overloadBase === undefined) return undefined;
    const literal = literals[position];
    if (literal === undefined) return undefined;
    const key = camelKey(literal);
    if (key === undefined) return undefined;
    // Two literals that convert to one key: both overloads involved keep
    // their numbered names.
    return (counts.get(key) ?? 0) > 1 ? undefined : key;
  });
}

function isComputed(binding: IRBindingName): boolean {
  return binding.name.startsWith("[") && binding.name.endsWith("]");
}

/** The JavaScript key a member binds, the way the semantic layer grouped it. */
function memberKey(member: IRBindingName): string {
  return member.jsName ?? member.name;
}

function membersOf(declaration: Declaration): IRBindingName[] {
  return [...declaration.properties, ...declaration.methods, ...declaration.getAccessors, ...declaration.setAccessors];
}

function parentsOf(declaration: Declaration): IRType[] {
  return declaration.kind === IRDeclKind.Class
    ? [declaration.extends, ...declaration.implements].filter((type): type is IRType => !!type)
    : declaration.extends;
}

function unwrapHeritageUtility(type: IRType, context: JsEmitContext): IRType {
  const identity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (identity && WRAPPERS.has(identity.qualifiedName) && type.genericArgs?.[0]) {
    return unwrapHeritageUtility(type.genericArgs[0], context);
  }
  return type;
}

/** A project class or interface a heritage type is, mirroring the declarations' own resolution. */
function projectParent(type: IRType, context: JsEmitContext): Declaration | undefined {
  const unwrapped = unwrapHeritageUtility(type, context);
  const fqn = unwrapped.reference?.resolvedFQN;
  const target = fqn ? context.index.typeTarget(fqn) : undefined;
  if (target?.kind !== "type") return undefined;
  const ir = target.facet.ir;
  if (ir.kind === IRDeclKind.Class) return ir as Declaration;
  if (ir.kind === IRDeclKind.Interface && !isCallableOnly(ir as IRInterface, target.facet)) return ir as Declaration;
  return undefined;
}

/**
 * The literal-keyed member names of one backend run: the keyed name of every
 * member that keeps one, computed per declaring declaration
 * and memoized for the run, so a restated member (D-50) carries the name its
 * declaring type gave it and a subclass redeclaring a group gets the same
 * names (policy rules 5 and 6). Created per render and never shared across
 * runs: a watch rebuild links a new program.
 */
export class OverloadNaming {
  private declaredMembers?: Map<IRBindingName, Declaration>;
  private readonly names = new Map<Declaration, Map<IRBindingName, string>>();
  private readonly inherited = new Map<Declaration, Map<string, Set<string>>>();
  /** The Dart name each class and interface is emitted under. */
  private readonly typeNames = new Map<Declaration, string>();

  /** The Dart name a member is written with: its keyed name when it has one, else today's. */
  nameOf(member: IRBindingName, context: JsEmitContext): string {
    if (member.overloadBase === undefined) return dartName(member);
    const declaration = this.declaringMemberOf(member, context);
    if (!declaration) return dartName(member);
    return this.namesOf(declaration, context).get(member) ?? dartName(member);
  }

  /** The class or interface that declares a member. */
  declaringMemberOf(member: IRBindingName, context: JsEmitContext): Declaration | undefined {
    if (!this.declaredMembers) {
      const declared = new Map<IRBindingName, Declaration>();
      for (const [fqn, group] of context.index.symbols) {
        for (const symbol of group) {
          for (const facet of symbol.facets) {
            if (facet.ir.kind !== IRDeclKind.Class && facet.ir.kind !== IRDeclKind.Interface) continue;
            const declaration = facet.ir as Declaration;
            this.typeNames.set(declaration, context.index.dartNameOf(context.index.aliasOwnerOf(fqn) ?? facet));
            for (const entry of membersOf(declaration)) {
              if (!declared.has(entry)) declared.set(entry, declaration);
            }
          }
        }
      }
      this.declaredMembers = declared;
    }
    return this.declaredMembers.get(member);
  }

  private namesOf(declaration: Declaration, context: JsEmitContext): Map<IRBindingName, string> {
    const cached = this.names.get(declaration);
    if (cached) return cached;
    // Stored before computing: an inherited walk that re-enters this
    // declaration (a heritage cycle, left out of the output anyway) reads the
    // empty map instead of recursing forever.
    const result = new Map<IRBindingName, string>();
    this.names.set(declaration, result);

    // The declaration's own overload members, grouped exactly the way the
    // semantic layer grouped them: staticness and the bound JavaScript key.
    const groups = new Map<string, IRMethod[]>();
    for (const method of declaration.methods) {
      if (method.overloadBase === undefined) continue;
      const key = `${method.isStatic ? "static" : "instance"}\u0000${memberKey(method)}`;
      const group = groups.get(key) ?? [];
      group.push(method);
      groups.set(key, group);
    }
    const candidates: { member: IRMethod; name: string; key: string }[] = [];
    for (const methods of groups.values()) {
      const keys = groupKeys(methods, context.index);
      methods.forEach((method, position) => {
        const key = keys[position];
        if (key !== undefined) candidates.push({ member: method, name: `${method.overloadBase}_${key}`, key: memberKey(method) });
      });
    }
    if (candidates.length === 0) return result;

    // The names the type carries today: a candidate equal to another member's
    // falls back (rule 4, "another member"); a member's own numbered name is
    // replaced by its candidate, and a key is never a bare number, so it
    // never collides with it. The type's own name is taken too: Dart reads a
    // member of that name as a constructor (RC2-005).
    const taken = new Set<string>();
    const typeName = this.typeNames.get(declaration);
    if (typeName !== undefined) taken.add(typeName);
    for (const member of membersOf(declaration)) {
      if (!isComputed(member)) taken.add(dartName(member));
    }
    const counts = new Map<string, number>();
    for (const candidate of candidates) counts.set(candidate.name, (counts.get(candidate.name) ?? 0) + 1);
    const inherited = this.inheritedNames(declaration, context);
    for (const candidate of candidates) {
      if (taken.has(candidate.name)) continue;
      if ((counts.get(candidate.name) ?? 0) > 1) continue;
      // An inherited or restated name under another JavaScript key is a
      // collision; under the candidate's own key it is the type redeclaring
      // that group, which keeps the name (rule 5).
      let collides = false;
      for (const [key, names] of inherited) {
        if (key !== candidate.key && names.has(candidate.name)) {
          collides = true;
          break;
        }
      }
      if (collides) continue;
      result.set(candidate.member, candidate.name);
    }
    return result;
  }

  /**
   * The member names every project supertype exposes, by the JavaScript key
   * they bind — the inherited names a keyed name must not equal (rule 4).
   * The walk mirrors `memberDartNames`: project parents in source order with
   * a seen guard against cycles.
   */
  private inheritedNames(declaration: Declaration, context: JsEmitContext): Map<string, Set<string>> {
    const cached = this.inherited.get(declaration);
    if (cached) return cached;
    const result = new Map<string, Set<string>>();
    this.inherited.set(declaration, result);
    const visit = (owner: Declaration, seen: Set<Declaration>) => {
      if (seen.has(owner)) return;
      seen.add(owner);
      for (const member of membersOf(owner)) {
        if (isComputed(member)) continue;
        const key = memberKey(member);
        const names = result.get(key) ?? new Set<string>();
        names.add(this.nameOf(member, context));
        result.set(key, names);
      }
      for (const parent of parentsOf(owner)) {
        const project = projectParent(parent, context);
        if (project) visit(project, seen);
      }
    };
    for (const parent of parentsOf(declaration)) {
      const project = projectParent(parent, context);
      if (project) visit(project, new Set());
    }
    return result;
  }
}

/**
 * The keyed names of every top-level function group of the program, against
 * every top-level name its file emits, and the keys themselves. The groups
 * mirror the semantic layer's: one group per FQN, every function facet of the
 * symbol in it. `numbered` answers with the numbered names; the result is what
 * the backend asks `ExportNames.settle` for, whose answer the declaring
 * library, its barrels and its aliases share (RC2-002).
 */
export function keyedTopLevelNames(numbered: ProgramIndex): {
  names: Map<SymbolFacet, string>;
  keys: Map<SymbolFacet, string>;
} {
  const names = new Map<SymbolFacet, string>();
  const keys = new Map<SymbolFacet, string>();
  const candidatesByFile = new Map<string, { facet: SymbolFacet; name: string }[]>();
  for (const [fqn, group] of numbered.symbols) {
    const entries = group.flatMap((symbol) =>
      symbol.facets.filter((facet) => facet.ir.kind === IRDeclKind.Function && facet.ir.overloadBase !== undefined),
    );
    if (entries.length === 0) continue;
    groupKeys(entries.map((facet) => facet.ir as IRFunction), numbered).forEach((key, position) => {
      const facet = entries[position];
      if (key === undefined || !facet.emit) return;
      keys.set(facet, key);
      const name = `${facet.ir.overloadBase}_${key}`;
      const file = sourceFileOfFQN(fqn);
      const candidates = candidatesByFile.get(file) ?? [];
      candidates.push({ facet, name: name.startsWith("_") ? publicSpelling(name) : name });
      candidatesByFile.set(file, candidates);
    });
  }
  if (candidatesByFile.size === 0) return { names, keys };

  const takenByFile = new Map<string, Set<string>>();
  for (const [fqn, group] of numbered.symbols) {
    const file = sourceFileOfFQN(fqn);
    if (!candidatesByFile.has(file)) continue;
    const taken = takenByFile.get(file) ?? new Set<string>();
    takenByFile.set(file, taken);
    for (const symbol of group) {
      for (const facet of symbol.facets) {
        if (!facet.emit) continue;
        const own = numbered.dartNameOf(facet);
        taken.add(own);
        for (const companion of generatedCompanionNames(facet, own)) taken.add(companion);
      }
    }
  }
  for (const [file, candidates] of candidatesByFile) {
    const taken = takenByFile.get(file)!;
    const counts = new Map<string, number>();
    for (const candidate of candidates) counts.set(candidate.name, (counts.get(candidate.name) ?? 0) + 1);
    for (const { facet, name } of candidates) {
      // Every other top-level name of the file and every other candidate
      // with the same name makes the candidate fall back (rule 4). So does a
      // name of the libraries that export it (D-65, `ExportNames.settle`).
      if (!taken.has(name) && counts.get(name) === 1) names.set(facet, name);
    }
  }
  return { names, keys };
}

/**
 * A top-level name with a leading underscore, which Dart would make private to
 * its library, as this output spells it: `$fn_1` for the overloads of `_fn`
 * (HD-30).
 */
export function publicSpelling(hidden: string): string {
  return `$${hidden.slice(1)}`;
}

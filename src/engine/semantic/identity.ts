import { IRDeclKind } from "@ir/declaration";
import { IRParameter, IRTypeParam } from "@ir/signature";
import { IRType, TypeKind } from "@ir/type";
import { IRTypeAlias } from "@ir/typealias";
import { Symbol } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { semanticKey } from "./shape";
import { followRedirects } from "./types";

/**
 * A key two types share when TypeScript calls them identical. The type of an
 * optional member holds `undefined` whether it is written or not.
 */
export type TypeIdentity = (type: IRType, isOptional?: boolean) => string;

/** A type in the form that is compared: what makes it another type to TypeScript, and only that. */
type Compared = IRType & { marks?: string[]; mutable?: boolean };

/**
 * Type identity for merged declarations (D-60, RC2-007). TypeScript compares
 * the types, not their spelling: an alias is what it names, `Array<T>` is
 * `T[]`, a parameter's name is no part of a function type, a union has no
 * nesting and no order, and one declaration may be written under two import
 * names.
 *
 * `files` are the files that declare the group being merged. An alias of
 * another file is compared by name only: a watch rebuild analyzes a file
 * without the ones it imports, and must decide as a cold run does (D-16).
 */
export function typeIdentity(
  draft: ReadonlyMap<string, readonly Symbol[]>,
  redirects: ReadonlyMap<string, string>,
  files: ReadonlySet<string>,
): TypeIdentity {
  type Scope = ReadonlyMap<string, IRType>;

  const aliasOf = (fqn: string): IRTypeAlias | undefined =>
    files.has(sourceFileOfFQN(fqn))
      ? (draft.get(fqn)?.[0]?.facets.find((facet) => facet.ir.kind === IRDeclKind.TypeAlias)?.ir as IRTypeAlias | undefined)
      : undefined;

  /** `null` and `undefined` as marks beside the type, wherever in it they were written. */
  const marksOf = (type: Compared): string[] => {
    if (type.marks) return type.marks;
    // `any | undefined` is `any`; `null | undefined` is parsed as an `any` with both.
    if (type.kind === TypeKind.Any && type.nullish !== "both") return [];
    if (!type.isNullable || type.kind === TypeKind.Null || type.kind === TypeKind.Undefined) return [];
    return type.nullish === undefined || type.nullish === "both" ? ["null", "undefined"] : [type.nullish];
  };
  const marked = (type: Compared, marks: readonly string[]): Compared => {
    const { nullish: _nullish, ...rest } = type;
    return { ...rest, isNullable: false, marks: [...new Set(marks)].sort() };
  };
  const nullableAs = (type: Compared, outer: IRType): Compared => marked(type, [...marksOf(type), ...marksOf(outer)]);
  const withoutUndefined = (type: Compared): Compared => marked(type, marksOf(type).filter((mark) => mark !== "undefined"));

  const params = (parameters: readonly IRTypeParam[], scope: Scope, open: ReadonlySet<string>): IRTypeParam[] =>
    parameters.map((parameter) => ({
      ...parameter,
      ...(parameter.constraint ? { constraint: normal(parameter.constraint, scope, open) } : {}),
      ...(parameter.default ? { default: normal(parameter.default, scope, open) } : {}),
    }));

  const parameter = (value: IRParameter, scope: Scope, open: ReadonlySet<string>): IRParameter => {
    const { bindingPattern: _pattern, ...rest } = value;
    // `this` is no parameter: its name says so.
    const type = normal(value.type, scope, open);
    return { ...rest, name: value.name === "this" ? "this" : "", type: value.isOptional ? withoutUndefined(type) : type };
  };

  function reference(type: IRType, scope: Scope, open: ReadonlySet<string>): Compared {
    const args = (type.genericArgs ?? []).map((argument) => normal(argument, scope, open));
    if (!type.reference && !type.host) {
      const bound = args.length === 0 ? scope.get(type.name) : undefined;
      return nullableAs(bound ?? { ...type, isNullable: false, genericArgs: args }, type);
    }
    if (
      type.host?.family === "typescript" &&
      (type.host.qualifiedName === "Array" || type.host.qualifiedName === "ReadonlyArray") &&
      args.length === 1
    ) {
      const mutable = type.host.qualifiedName === "Array";
      return nullableAs({ kind: TypeKind.Array, name: "array", isNullable: false, mutable, elementType: args[0] } as Compared, type);
    }
    if (type.reference?.lookup.kind !== "checker") return marked({ ...type, genericArgs: args }, marksOf(type));
    const candidates = [
      ...new Set(
        type.reference.lookup.candidates.map((fqn) =>
          files.has(sourceFileOfFQN(fqn)) ? followRedirects(redirects, fqn) : fqn,
        ),
      ),
    ].sort();
    const alias = candidates.length === 1 && !open.has(candidates[0]) ? aliasOf(candidates[0]) : undefined;
    if (alias) {
      const inner = new Set([...open, candidates[0]]);
      const bound = new Map<string, IRType>();
      alias.typeParams.forEach((each, position) => {
        const argument = args[position] ?? (each.default ? normal(each.default, bound, inner) : undefined);
        if (argument) bound.set(each.name, argument);
      });
      return nullableAs(normal(alias.type, bound, inner), type);
    }
    return nullableAs(
      {
        kind: type.kind,
        name: "",
        isNullable: false,
        genericArgs: args,
        reference: { writtenName: "", lookup: { kind: "checker", candidates } },
      },
      type,
    );
  }

  function union(type: IRType, scope: Scope, open: ReadonlySet<string>): Compared {
    const members = new Map<string, IRType>();
    const marks = marksOf(type);
    const add = (member: Compared) => {
      marks.push(...marksOf(member));
      // An alias may be nothing but one of the two.
      if (member.kind === TypeKind.Null) marks.push("null");
      else if (member.kind === TypeKind.Undefined) marks.push("undefined");
      else if (member.kind === TypeKind.Union) member.unionTypes?.forEach(add);
      else {
        const bare = marked(member, []);
        members.set(semanticKey(bare), bare);
      }
    };
    for (const member of type.unionTypes ?? []) add(normal(member, scope, open));
    // `any` takes the rest of the union in; `true | false` is how `boolean` is defined.
    const all = [...members.values()];
    const any = all.find((member) => member.kind === TypeKind.Any);
    if (any) return any;
    const literals = all.filter((member) => member.kind === TypeKind.BooleanLiteral);
    if (new Set(literals.map((member) => member.literalValue)).size === 2) {
      const bool = marked({ kind: TypeKind.Boolean, name: TypeKind.Boolean, isNullable: false }, []);
      for (const literal of literals) members.delete(semanticKey(literal));
      members.set(semanticKey(bool), bool);
    }
    const [only, ...others] = members.values();
    if (only && others.length === 0) return marked(only, marks);
    return marked({ kind: type.kind, name: type.name, isNullable: false, unionTypes: [...members.values()] }, marks);
  }

  function normal(type: IRType, scope: Scope, open: ReadonlySet<string>): Compared {
    if (type.kind === TypeKind.TypeReference) return reference(type, scope, open);
    if (type.kind === TypeKind.Union) return union(type, scope, open);
    let inner = scope;
    if (type.typeParams?.some((each) => scope.has(each.name))) {
      const own = new Set(type.typeParams.map((each) => each.name));
      inner = new Map([...scope].filter(([name]) => !own.has(name)));
    }
    const each = (types: readonly IRType[]) => types.map((value) => normal(value, inner, open));
    // Tuple positions carry their own `?`, which holds `undefined` too.
    const position = (value: Compared): Compared => (value.isOptional ? withoutUndefined(value) : value);
    const compared: Compared = {
      ...type,
      ...(type.genericArgs ? { genericArgs: each(type.genericArgs) } : {}),
      ...(type.tupleTypes ? { mutable: !type.isReadonlyArray, tupleTypes: each(type.tupleTypes).map(position) } : {}),
      ...(type.intersectionTypes ? { intersectionTypes: each(type.intersectionTypes) } : {}),
      ...(type.kind === TypeKind.Array ? { mutable: !type.isReadonlyArray } : {}),
      ...(type.elementType ? { elementType: normal(type.elementType, inner, open) } : {}),
      ...(type.typeParams ? { typeParams: params(type.typeParams, inner, open) } : {}),
      ...(type.parameters ? { parameters: type.parameters.map((value) => parameter(value, inner, open)) } : {}),
      ...(type.returnType ? { returnType: normal(type.returnType, inner, open) } : {}),
    };
    // `null` and `undefined` themselves are told apart by their kind.
    return type.kind === TypeKind.Null || type.kind === TypeKind.Undefined ? compared : marked(compared, marksOf(type));
  }

  return (type, isOptional = false) => {
    const compared = normal(type, new Map(), new Set());
    return semanticKey(isOptional ? withoutUndefined(compared) : compared);
  };
}

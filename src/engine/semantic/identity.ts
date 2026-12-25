import { IRDeclKind } from "@ir/declaration";
import { IRParameter, IRTypeParam } from "@ir/signature";
import { IRType, TypeKind } from "@ir/type";
import { IRTypeAlias } from "@ir/typealias";
import { Symbol } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { semanticKey } from "./shape";
import { followRedirects } from "./types";

/** A key two types share when TypeScript calls them identical. */
export type TypeIdentity = (type: IRType) => string;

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

  const nullableAs = (type: IRType, outer: IRType): IRType =>
    outer.isNullable && !type.isNullable ? { ...type, isNullable: true } : type;

  const params = (parameters: readonly IRTypeParam[], scope: Scope, open: ReadonlySet<string>): IRTypeParam[] =>
    parameters.map((parameter) => ({
      ...parameter,
      ...(parameter.constraint ? { constraint: normal(parameter.constraint, scope, open) } : {}),
      ...(parameter.default ? { default: normal(parameter.default, scope, open) } : {}),
    }));

  const parameter = (value: IRParameter, scope: Scope, open: ReadonlySet<string>): IRParameter => {
    const { bindingPattern: _pattern, ...rest } = value;
    // `this` is no parameter: its name says so.
    return { ...rest, name: value.name === "this" ? "this" : "", type: normal(value.type, scope, open) };
  };

  function reference(type: IRType, scope: Scope, open: ReadonlySet<string>): IRType {
    const args = (type.genericArgs ?? []).map((argument) => normal(argument, scope, open));
    if (!type.reference && !type.host) {
      const bound = args.length === 0 ? scope.get(type.name) : undefined;
      return bound ? nullableAs(bound, type) : { ...type, genericArgs: args };
    }
    if (
      type.host?.family === "typescript" &&
      (type.host.qualifiedName === "Array" || type.host.qualifiedName === "ReadonlyArray") &&
      args.length === 1
    ) {
      return { kind: TypeKind.Array, name: "array", isNullable: type.isNullable, elementType: args[0] };
    }
    if (type.reference?.lookup.kind !== "checker") return { ...type, genericArgs: args };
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
    return {
      kind: type.kind,
      name: "",
      isNullable: type.isNullable,
      genericArgs: args,
      reference: { writtenName: "", lookup: { kind: "checker", candidates } },
    };
  }

  function union(type: IRType, scope: Scope, open: ReadonlySet<string>): IRType {
    const members = new Map<string, IRType>();
    let isNullable = type.isNullable;
    const add = (member: IRType) => {
      if (member.isNullable) isNullable = true;
      if (member.kind === TypeKind.Union) return member.unionTypes?.forEach(add);
      const bare = { ...member, isNullable: false };
      members.set(semanticKey(bare), bare);
    };
    for (const member of type.unionTypes ?? []) add(normal(member, scope, open));
    const [only, ...others] = members.values();
    if (only && others.length === 0) return { ...only, isNullable };
    return { kind: type.kind, name: type.name, isNullable, unionTypes: [...members.values()] };
  }

  function normal(type: IRType, scope: Scope, open: ReadonlySet<string>): IRType {
    if (type.kind === TypeKind.TypeReference) return reference(type, scope, open);
    if (type.kind === TypeKind.Union) return union(type, scope, open);
    let inner = scope;
    if (type.typeParams?.some((each) => scope.has(each.name))) {
      const own = new Set(type.typeParams.map((each) => each.name));
      inner = new Map([...scope].filter(([name]) => !own.has(name)));
    }
    const each = (types: readonly IRType[]) => types.map((value) => normal(value, inner, open));
    return {
      ...type,
      ...(type.genericArgs ? { genericArgs: each(type.genericArgs) } : {}),
      ...(type.tupleTypes ? { tupleTypes: each(type.tupleTypes) } : {}),
      ...(type.intersectionTypes ? { intersectionTypes: each(type.intersectionTypes) } : {}),
      ...(type.elementType ? { elementType: normal(type.elementType, inner, open) } : {}),
      ...(type.typeParams ? { typeParams: params(type.typeParams, inner, open) } : {}),
      ...(type.parameters ? { parameters: type.parameters.map((value) => parameter(value, inner, open)) } : {}),
      ...(type.returnType ? { returnType: normal(type.returnType, inner, open) } : {}),
    };
  }

  return (type) => semanticKey(normal(type, new Map(), new Set()));
}

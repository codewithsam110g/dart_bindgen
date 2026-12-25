import { IRClass } from "@ir/class";
import { IRDeclKind } from "@ir/declaration";
import {
  IRGetAccessor,
  IRInterface,
  IRMethod,
  IRProperties,
  IRSetAccessor,
} from "@ir/interface";
import { IRVisibility } from "@ir/node";
import { IRConstructSignature, IRTypeParam } from "@ir/signature";
import { IRType, TypeKind } from "@ir/type";
import { IRVariable } from "@ir/variable";
import {
  namespaceOfSymbolType,
  Symbol,
  SymbolFacet,
  SymbolType,
} from "@/symbol";
import { typeIdentity, TypeIdentity } from "./identity";
import { semanticKey } from "./shape";
import { followRedirects, SemanticReport } from "./types";

export function mergeDeclarationGroups(
  draft: Map<string, Symbol[]>,
  report: SemanticReport,
  redirects: Map<string, string>,
): void {
  mergeSameFQNTypeDeclarations(draft, report, redirects);
  mergeConstructorCompanions(draft, report, redirects);
  mergeDefaultInterfaceValues(draft, report, redirects);
  diagnoseUnsupportedGroups(draft, report);
}

function mergeSameFQNTypeDeclarations(
  draft: Map<string, Symbol[]>,
  report: SemanticReport,
  redirects: ReadonlyMap<string, string>,
): void {
  for (const [fqn, group] of draft) {
    const symbol = group[0];
    const identity = typeIdentity(draft, redirects, new Set(symbol.facets.map((facet) => facet.origin.filePath)));
    const interfaces = symbol.facets.filter(
      (facet) => facet.ir.kind === IRDeclKind.Interface,
    );
    const classes = symbol.facets.filter(
      (facet) => facet.ir.kind === IRDeclKind.Class,
    );

    if (interfaces.length > 1) {
      const merged = mergeInterfaces(fqn, interfaces, report, identity);
      if (merged) {
        symbol.facets = [
          ...symbol.facets.filter(
            (facet) => facet.ir.kind !== IRDeclKind.Interface,
          ),
          merged,
        ].sort(bySourceOrder);
        report.declarationGroupsMerged++;
      }
    }

    const currentInterfaces = symbol.facets.filter(
      (facet) => facet.ir.kind === IRDeclKind.Interface,
    );
    const currentClasses = symbol.facets.filter(
      (facet) => facet.ir.kind === IRDeclKind.Class,
    );
    if (currentClasses.length === 1 && currentInterfaces.length === 1) {
      const merged = mergeClassInterface(
        fqn,
        currentClasses[0],
        currentInterfaces[0],
        report,
        identity,
      );
      if (merged) {
        symbol.facets = [
          ...symbol.facets.filter(
            (facet) =>
              facet.ir.kind !== IRDeclKind.Class &&
              facet.ir.kind !== IRDeclKind.Interface,
          ),
          merged,
        ].sort(bySourceOrder);
        report.declarationGroupsMerged++;
      }
    } else if (classes.length > 1 || currentClasses.length > 1) {
      diagnoseConflict(
        report,
        fqn,
        "Multiple class declarations cannot be merged safely",
      );
    }
  }
}

function mergeInterfaces(
  fqn: string,
  facets: readonly SymbolFacet[],
  report: SemanticReport,
  identity: TypeIdentity,
): SymbolFacet | undefined {
  const declarations = facets.map(
    (facet) => facet.ir as IRInterface,
  );
  const typeParams = mergedTypeParameters(
    declarations.map((value) => value.typeParams),
    identity,
  );
  if (!typeParams) {
    diagnoseConflict(report, fqn, "Interface type parameters are incompatible");
    return undefined;
  }

  const properties = mergeNamedMembers(
    declarations.flatMap((value) => value.properties),
    (value) => value.type,
    identity,
  );
  const getters = mergeNamedMembers(
    declarations.flatMap((value) => value.getAccessors),
    (value) => value.type,
    identity,
  );
  const setters = mergeNamedMembers(
    declarations.flatMap((value) => value.setAccessors),
    (value) => value.parameter.type,
    identity,
  );
  if (!properties || !getters || !setters) {
    diagnoseConflict(
      report,
      fqn,
      "Interface declarations contain conflicting non-overload members",
    );
    return undefined;
  }

  const canonical = structuredClone(declarations[0]);
  canonical.jsDoc = combinedDocs(declarations);
  // The union, not the first declaration's list: a later declaration may add
  // a defaulted parameter the first one omits.
  canonical.typeParams = typeParams;
  canonical.extends = uniqueSemantic(
    declarations.flatMap((value) => value.extends),
  );
  canonical.properties = foldAccessorProperties(properties, getters, setters, identity);
  canonical.methods = uniqueSemantic(
    declarations.flatMap((value) => value.methods),
    methodKey,
  );
  canonical.callSignatures = uniqueSemantic(
    declarations.flatMap((value) => value.callSignatures),
  );
  canonical.constructSignatures = uniqueSemantic(
    declarations.flatMap((value) => value.constructSignatures),
  );
  canonical.getAccessors = getters;
  canonical.setAccessors = setters;
  canonical.indexSignatures = uniqueSemantic(
    declarations.flatMap((value) => value.indexSignatures),
  );

  return combinedFacet(facets, SymbolType.INTERFACE, canonical, "type");
}

function mergeClassInterface(
  fqn: string,
  classFacet: SymbolFacet,
  interfaceFacet: SymbolFacet,
  report: SemanticReport,
  identity: TypeIdentity,
): SymbolFacet | undefined {
  const classDeclaration = classFacet.ir as IRClass;
  const interfaceDeclaration = interfaceFacet.ir as IRInterface;
  const typeParams = mergedTypeParameters(
    [classDeclaration.typeParams, interfaceDeclaration.typeParams],
    identity,
  );
  if (!typeParams) {
    diagnoseConflict(report, fqn, "Class/interface type parameters are incompatible");
    return undefined;
  }
  if (
    interfaceDeclaration.callSignatures.length > 0 ||
    interfaceDeclaration.constructSignatures.length > 0
  ) {
    diagnoseConflict(
      report,
      fqn,
      "Callable or constructable interface facets cannot be folded into IRClass",
    );
    return undefined;
  }

  const properties = mergeNamedMembers(
    [...classDeclaration.properties, ...interfaceDeclaration.properties],
    (value) => value.type,
    identity,
  );
  const getters = mergeNamedMembers(
    [...classDeclaration.getAccessors, ...interfaceDeclaration.getAccessors],
    (value) => value.type,
    identity,
  );
  const setters = mergeNamedMembers(
    [...classDeclaration.setAccessors, ...interfaceDeclaration.setAccessors],
    (value) => value.parameter.type,
    identity,
  );
  if (!properties || !getters || !setters) {
    diagnoseConflict(
      report,
      fqn,
      "Class/interface declarations contain conflicting non-overload members",
    );
    return undefined;
  }

  const merged = structuredClone(classDeclaration);
  merged.jsDoc = combinedDocs([classDeclaration, interfaceDeclaration]);
  // The union, not the class's own list: the interface may add a defaulted
  // parameter the class omits, or keep one the class defaults.
  merged.typeParams = typeParams;
  merged.implements = uniqueSemantic([
    ...merged.implements,
    ...interfaceDeclaration.extends,
  ]);
  merged.properties = foldAccessorProperties(properties, getters, setters, identity);
  merged.methods = uniqueSemantic(
    [...merged.methods, ...interfaceDeclaration.methods],
    methodKey,
  );
  merged.getAccessors = getters;
  merged.setAccessors = setters;
  merged.indexSignatures = uniqueSemantic([
    ...merged.indexSignatures,
    ...interfaceDeclaration.indexSignatures,
  ]);
  return combinedFacet(
    [classFacet, interfaceFacet],
    SymbolType.CLASS,
    merged,
    "both",
  );
}

function mergeConstructorCompanions(
  draft: Map<string, Symbol[]>,
  report: SemanticReport,
  redirects: Map<string, string>,
): void {
  const variables = [...draft.entries()].flatMap(([fqn, group]) =>
    group[0].facets
      .filter((facet) => facet.ir.kind === IRDeclKind.Variable)
      .map((facet) => ({ fqn, facet })),
  );

  for (const { fqn: variableFQN, facet: variableFacet } of variables) {
    const shape = anonymousValueShape(variableFacet, draft);
    if (!shape) continue;
    const target = constructorTarget(shape.facet.ir as IRInterface, redirects);
    if (target.kind === "none") continue;
    if (target.kind === "ambiguous") {
      report.diagnostics.push({
        code: "AMBIGUOUS_CONSTRUCTOR_COMPANION",
        ownerFQN: variableFQN,
        action: "preservedUnmerged",
        message: `Constructor companion targets disagree: ${target.candidates.join(", ")}`,
      });
      continue;
    }

    const targetGroup = draft.get(target.fqn);
    const targetFacet = targetGroup?.[0].facets.find(
      (facet) => facet.ir.kind === IRDeclKind.Interface,
    );
    if (!targetFacet) {
      diagnoseConflict(
        report,
        variableFQN,
        `Constructor target '${target.fqn}' is not an interface binding`,
      );
      continue;
    }

    const targetIR = targetFacet.ir as IRInterface;
    const shapeIR = shape.facet.ir as IRInterface;
    const unsupported = unsupportedConstructorCompanion(targetIR, shapeIR);
    if (unsupported) {
      diagnoseConflict(report, variableFQN, unsupported);
      continue;
    }

    const synthesized = synthesizeClass(
      variableFacet,
      targetFacet,
      shape.facet,
    );
    const variableGroup = draft.get(variableFQN)![0];
    const unrelatedVariableFacets = variableGroup.facets.filter(
      (facet) => facet !== variableFacet && facet !== targetFacet,
    );
    variableGroup.facets = [...unrelatedVariableFacets, synthesized].sort(
      bySourceOrder,
    );

    draft.delete(shape.fqn);
    redirects.set(shape.fqn, variableFQN);
    report.redirects.push({
      fromFQN: shape.fqn,
      toFQN: variableFQN,
      reason: "constructorCompanion",
    });
    if (target.fqn !== variableFQN) {
      draft.delete(target.fqn);
      redirects.set(target.fqn, variableFQN);
      report.redirects.push({
        fromFQN: target.fqn,
        toFQN: variableFQN,
        reason: "constructorCompanion",
      });
    }
    report.declarationGroupsMerged++;
  }
}

function mergeDefaultInterfaceValues(
  draft: Map<string, Symbol[]>,
  report: SemanticReport,
  redirects: Map<string, string>,
): void {
  for (const [fqn, group] of [...draft]) {
    const symbol = group[0];
    const interfaceFacet = symbol.facets.find(
      (facet) => facet.ir.kind === IRDeclKind.Interface,
    );
    const variableFacet = symbol.facets.find(
      (facet) => facet.ir.kind === IRDeclKind.Variable,
    );
    if (!interfaceFacet || !variableFacet) continue;

    const shape = anonymousValueShape(variableFacet, draft);
    if (!shape) continue;
    const shapeIR = shape.facet.ir as IRInterface;
    const constructor = constructorTarget(shapeIR, redirects);
    if (constructor.kind !== "none") {
      diagnoseConflict(
        report,
        fqn,
        "Constructable value shapes cannot be folded into an interface",
      );
      continue;
    }
    if (shapeIR.callSignatures.length > 0) {
      diagnoseConflict(
        report,
        fqn,
        "Callable value shapes cannot be folded into an interface",
      );
      continue;
    }
    if (shapeIR.indexSignatures.length > 0) {
      diagnoseConflict(
        report,
        fqn,
        "Value-side index signatures cannot be represented as static interface members",
      );
      continue;
    }

    const base = interfaceFacet.ir as IRInterface;
    const merged = structuredClone(base);
    merged.jsDoc = combinedDocs([base, variableFacet.ir]);
    merged.properties = [
      ...merged.properties,
      ...shapeIR.properties.map(asStaticProperty),
    ];
    merged.methods = [
      ...merged.methods,
      ...shapeIR.methods.map(asStaticMethod),
    ];
    merged.getAccessors = [
      ...merged.getAccessors,
      ...shapeIR.getAccessors.map((value) => ({ ...value, isStatic: true })),
    ];
    merged.setAccessors = [
      ...merged.setAccessors,
      ...shapeIR.setAccessors.map((value) => ({ ...value, isStatic: true })),
    ];

    const combined = combinedFacet(
      [interfaceFacet, variableFacet, shape.facet],
      SymbolType.INTERFACE,
      merged,
      "both",
    );
    symbol.facets = [
      ...symbol.facets.filter(
        (facet) => facet !== interfaceFacet && facet !== variableFacet,
      ),
      combined,
    ].sort(bySourceOrder);
    draft.delete(shape.fqn);
    redirects.set(shape.fqn, fqn);
    report.redirects.push({
      fromFQN: shape.fqn,
      toFQN: fqn,
      reason: "constructorCompanion",
    });
    report.declarationGroupsMerged++;
  }
}

function anonymousValueShape(
  variableFacet: SymbolFacet,
  draft: ReadonlyMap<string, readonly Symbol[]>,
): { fqn: string; facet: SymbolFacet } | undefined {
  const variable = variableFacet.ir as IRVariable;
  if (
    variable.type.kind !== TypeKind.TypeReference ||
    variable.type.reference?.lookup.kind !== "checker" ||
    variable.type.reference.lookup.candidates.length !== 1
  ) {
    return undefined;
  }
  const fqn = variable.type.reference.lookup.candidates[0];
  const facet = draft
    .get(fqn)?.[0]
    .facets.find(
      (candidate) =>
        candidate.ir.kind === IRDeclKind.Interface &&
        candidate.synthetic === "anonymousType",
    );
  return facet ? { fqn, facet } : undefined;
}

function unsupportedConstructorCompanion(
  target: IRInterface,
  shape: IRInterface,
): string | undefined {
  if (target.callSignatures.length > 0) {
    return "Callable constructor targets cannot be folded into IRClass";
  }
  if (target.constructSignatures.length > 0) {
    return "Constructable constructor targets cannot be folded into IRClass";
  }
  if (shape.callSignatures.length > 0) {
    return "Callable constructor value shapes cannot be folded into IRClass";
  }
  if (shape.indexSignatures.length > 0) {
    return "Constructor value-side index signatures cannot be folded into IRClass";
  }
  return undefined;
}

type ConstructorTarget =
  | { kind: "none" }
  | { kind: "resolved"; fqn: string }
  | { kind: "ambiguous"; candidates: string[] };

/**
 * The declaration a constructor-shaped value constructs. `prototype: X` and
 * `new (): X` name X by every declaration of its symbol, and a global declared
 * in several files has one per file (`a.d.ts::X`, `b.d.ts::X`): the global
 * merge has already folded them into one, so candidates are followed through
 * its redirects before they are counted, or the target would look ambiguous
 * (HD-06).
 */
function constructorTarget(
  shape: IRInterface,
  redirects: ReadonlyMap<string, string>,
): ConstructorTarget {
  const candidates: string[] = [];
  const prototype = shape.properties.find(
    (property) => property.name === "prototype",
  );
  if (prototype) candidates.push(...referenceCandidates(prototype.type));
  for (const signature of shape.constructSignatures) {
    if (signature.returnType) {
      candidates.push(...referenceCandidates(signature.returnType));
    }
  }
  const unique = [
    ...new Set(candidates.map((fqn) => followRedirects(redirects, fqn))),
  ].sort();
  if (shape.constructSignatures.length === 0 && !prototype) {
    return { kind: "none" };
  }
  if (unique.length === 1) return { kind: "resolved", fqn: unique[0] };
  return { kind: "ambiguous", candidates: unique };
}

function referenceCandidates(type: IRType): string[] {
  return type.reference?.lookup.kind === "checker"
    ? type.reference.lookup.candidates
    : [];
}

function synthesizeClass(
  variableFacet: SymbolFacet,
  targetFacet: SymbolFacet,
  shapeFacet: SymbolFacet,
): SymbolFacet {
  const variable = variableFacet.ir as IRVariable;
  const target = targetFacet.ir as IRInterface;
  const shape = shapeFacet.ir as IRInterface;
  const declaration: IRClass = {
    kind: IRDeclKind.Class,
    name: variable.name,
    modifiers: variable.modifiers,
    loc: variable.loc,
    jsDoc: combinedDocs([target, variable]),
    extends: undefined,
    implements: structuredClone(target.extends),
    isAbstract: false,
    typeParams: structuredClone(target.typeParams),
    ...(target.hostAugmentation
      ? { hostAugmentation: structuredClone(target.hostAugmentation) }
      : {}),
    constructors: shape.constructSignatures.map(asConstructor),
    properties: [
      ...structuredClone(target.properties),
      ...shape.properties
        .filter((property) => property.name !== "prototype")
        .map(asStaticProperty),
    ],
    methods: [
      ...structuredClone(target.methods),
      ...shape.methods.map(asStaticMethod),
    ],
    getAccessors: [
      ...structuredClone(target.getAccessors),
      ...shape.getAccessors.map((value) => ({ ...value, isStatic: true })),
    ],
    setAccessors: [
      ...structuredClone(target.setAccessors),
      ...shape.setAccessors.map((value) => ({ ...value, isStatic: true })),
    ],
    indexSignatures: structuredClone(target.indexSignatures),
  };
  return combinedFacet(
    [variableFacet, targetFacet, shapeFacet],
    SymbolType.CLASS,
    declaration,
    "both",
  );
}

/**
 * A class constructor has no return type. A signature with type parameters of its
 * own keeps it: the return type is what ties those parameters to the class's, and
 * the backend cannot map them without it (HD-25).
 */
function asConstructor(signature: IRConstructSignature): IRConstructSignature {
  const clone = structuredClone(signature);
  if (clone.typeParams.length === 0) delete clone.returnType;
  return clone;
}

function asStaticProperty(property: IRProperties): IRProperties {
  return { ...structuredClone(property), isStatic: true };
}

function asStaticMethod(method: IRMethod): IRMethod {
  return { ...structuredClone(method), isStatic: true };
}

function combinedFacet(
  facets: readonly SymbolFacet[],
  type: SymbolType,
  ir: SymbolFacet["ir"],
  namespace: SymbolFacet["namespace"],
): SymbolFacet {
  const sorted = [...facets].sort(bySourceOrder);
  return {
    type,
    namespace,
    ir,
    origin: structuredClone(sorted[0].origin),
    emit: sorted.some((facet) => facet.emit),
    provenance: sorted.flatMap((facet) => facet.provenance),
  };
}

/**
 * The type parameters TypeScript gives merged declarations (TS2428's rule,
 * `areTypeParametersIdentical`): the union of the declarations' lists by
 * position — the order the lists arrive in does not change the result. Names
 * must agree at every position; a constraint or a default one declaration
 * writes is the merged parameter's when another side leaves it out, and two
 * that differ are incompatible; a declaration may omit trailing parameters
 * only when every omitted one has a default (a list with an omitted
 * non-default parameter cannot be completed). Returns undefined when the
 * lists cannot be merged.
 */
function mergedTypeParameters(
  lists: readonly IRTypeParam[][],
  identity: TypeIdentity,
): IRTypeParam[] | undefined {
  const union: IRTypeParam[] = [];
  for (const list of lists) {
    for (const [index, parameter] of list.entries()) {
      const existing = union[index];
      if (!existing) {
        union.push(structuredClone(parameter));
        continue;
      }
      if (existing.name !== parameter.name) return undefined;
      if (existing.constraint && parameter.constraint) {
        if (
          identity(existing.constraint) !== identity(parameter.constraint)
        ) {
          return undefined;
        }
      } else if (!existing.constraint && parameter.constraint) {
        existing.constraint = structuredClone(parameter.constraint);
      }
      if (existing.default && parameter.default) {
        if (
          identity(existing.default) !== identity(parameter.default)
        ) {
          return undefined;
        }
      } else if (!existing.default && parameter.default) {
        existing.default = structuredClone(parameter.default);
      }
    }
  }
  // TypeScript checks each declaration's count against the union's: between
  // the first defaulted parameter's position and the union's length.
  let minimum = 0;
  union.forEach((parameter, index) => {
    if (!parameter.default) minimum = index + 1;
  });
  for (const list of lists) {
    if (list.length < minimum) return undefined;
  }
  return union;
}

type NamedMember = IRProperties | IRGetAccessor | IRSetAccessor;

/**
 * The key a member merges by: the JavaScript key it binds, not its spelling
 * (PLN-008), and the object it is on. `static tag` and `tag` are two members.
 */
function memberIdentity(member: NamedMember): string {
  return `${member.isStatic ? "static" : "instance"}\u0000${member.jsName ?? member.name}`;
}

/** Writing `public` says nothing: TypeScript compares a member without it as equal. */
function comparedVisibility(visibility: IRVisibility | undefined): IRVisibility | undefined {
  return visibility === "public" ? undefined : visibility;
}

/**
 * Merges members of one kind, or returns undefined when TypeScript refuses
 * the declarations: a member declared twice has identical modifiers (TS2687)
 * and an identical type (TS2717). Nothing else the two halves write makes a
 * difference: an explicit `public`, the spelling of the name or of the type,
 * an `undefined` an optional property holds anyway.
 */
function mergeNamedMembers<T extends NamedMember>(
  members: readonly T[],
  typeOf: (member: T) => IRType,
  identity: TypeIdentity,
): T[] | undefined {
  const compared = (member: T): string => {
    const { isOptional = false, isReadonly = false } = member as Partial<IRProperties>;
    return JSON.stringify([
      isOptional,
      isReadonly,
      member.isAbstract,
      comparedVisibility(member.visibility) ?? null,
      identity(typeOf(member), isOptional),
    ]);
  };
  const byKey = new Map<string, T>();
  for (const member of members) {
    const key = memberIdentity(member);
    const previous = byKey.get(key);
    if (!previous) byKey.set(key, structuredClone(member));
    else if (compared(previous) !== compared(member)) return undefined;
  }
  return [...byKey.values()];
}

/**
 * One half may write an accessor where the other writes a property
 * (`get x(): number` and `x: number`): TypeScript sees one member, and it is
 * the accessor's, read-only when that has no setter. A setter alone adds
 * nothing to a property. Different types stay two members, as written.
 */
function foldAccessorProperties(
  properties: readonly IRProperties[],
  getters: readonly IRGetAccessor[],
  setters: IRSetAccessor[],
  identity: TypeIdentity,
): IRProperties[] {
  return properties.filter((property) => {
    const same = (member: NamedMember, type: IRType) =>
      memberIdentity(member) === memberIdentity(property) && identity(type) === identity(property.type);
    if (getters.some((getter) => same(getter, getter.type))) return false;
    const setter = setters.findIndex((each) => same(each, each.parameter.type));
    if (setter >= 0 && !property.isReadonly) setters.splice(setter, 1);
    return true;
  });
}

function methodKey(method: IRMethod): string {
  return semanticKey({ ...method, visibility: comparedVisibility(method.visibility) });
}

function uniqueSemantic<T>(values: readonly T[], keyOf: (value: T) => string = semanticKey): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const value of values) {
    const key = keyOf(value);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(structuredClone(value));
  }
  return result;
}

function combinedDocs(
  declarations: readonly { jsDoc?: string }[],
): string | undefined {
  const docs = [
    ...new Set(
      declarations
        .map((declaration) => declaration.jsDoc?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  return docs.length > 0 ? docs.join("\n\n") : undefined;
}

function diagnoseUnsupportedGroups(
  draft: ReadonlyMap<string, readonly Symbol[]>,
  report: SemanticReport,
): void {
  for (const [fqn, group] of draft) {
    const facets = group[0].facets;
    if (facets.length < 2) continue;
    const kinds = facets.map((facet) => facet.ir.kind);
    const allFunctions = kinds.every((kind) => kind === IRDeclKind.Function);
    const typeValuePair =
      facets.some((facet) => facet.namespace === "type") &&
      facets.some((facet) => facet.namespace === "value");
    // One class with its function, or with a global `var`: each has a name of its own (D-67).
    const besideClass = kinds.filter((kind) => kind !== IRDeclKind.Class);
    const classValuePair =
      besideClass.length === kinds.length - 1 &&
      (besideClass.every((kind) => kind === IRDeclKind.Function) ||
        (besideClass.length === 1 && besideClass[0] === IRDeclKind.Variable));
    if (allFunctions || typeValuePair || classValuePair) continue;
    report.diagnostics.push({
      code: "UNSUPPORTED_DECLARATION_GROUP",
      ownerFQN: fqn,
      action: "preservedUnmerged",
      message: `Declaration group is preserved without merging: ${kinds.join(", ")}`,
    });
  }
}

function diagnoseConflict(
  report: SemanticReport,
  fqn: string,
  message: string,
): void {
  if (
    report.diagnostics.some(
      (diagnostic) =>
        diagnostic.code === "DECLARATION_MERGE_CONFLICT" &&
        diagnostic.ownerFQN === fqn &&
        diagnostic.message === message,
    )
  ) {
    return;
  }
  report.diagnostics.push({
    code: "DECLARATION_MERGE_CONFLICT",
    ownerFQN: fqn,
    action: "preservedUnmerged",
    message,
  });
}

function bySourceOrder(a: SymbolFacet, b: SymbolFacet): number {
  return a.origin.sourceOrder - b.origin.sourceOrder;
}

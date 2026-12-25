import { Symbol, SymbolFacet } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { IRDeclKind } from "@ir/declaration";
import { IREnum } from "@ir/enum";
import { IRTypeParam } from "@ir/signature";
import { IRClass } from "@ir/class";
import { IRInterface } from "@ir/interface";
import { IRTypeAlias } from "@ir/typealias";
import { IRHostTypeIdentity, TypeKind } from "@ir/type";
import { sdkMapping } from "./types";
import { forEachIRType } from "@ir/visit";
import type { ExportNames } from "./exportNames";

/** What a resolved reference denotes on the Dart side. */
export type TypeTarget =
  | {
      kind: "type";
      fqn: string;
      file: string;
      dartName: string;
      typeParams: readonly IRTypeParam[];
      facet: SymbolFacet;
    }
  | {
      /** TypeScript enums are numbers/strings at runtime; uses lower to that. */
      kind: "enumValue";
      dartType: "num" | "String" | "Object";
    };

/**
 * What a backend writes top-level declarations under, where that is not the
 * name the semantic layer allocated.
 */
export interface TopLevelNaming {
  /** The Dart name of a facet the backend renames. */
  names: ReadonlyMap<SymbolFacet, string>;
  /** Which library exports what, for the names made up beside TypeScript's own (D-65). */
  exports?: ExportNames;
}

/**
 * Public names for the declarations whose allocated name starts with `_`: the
 * overloads of an exported `_fn` (`_fn_1`), which other Dart libraries could
 * not call. `spell` gives the backend's spelling (HD-30); a collision takes a
 * suffix.
 */
export function unhideTopLevelNames(
  symbols: ReadonlyMap<string, readonly Symbol[]>,
  spell: (hidden: string) => string,
  reserved: ReadonlySet<string> = new Set(),
): Map<SymbolFacet, string> {
  const byFile = new Map<string, { fqn: string; facet: SymbolFacet; raw: string }[]>();
  const takenByFile = new Map<string, Set<string>>();
  for (const [fqn, group] of symbols) {
    const file = sourceFileOfFQN(fqn);
    let taken = takenByFile.get(file);
    if (!taken) takenByFile.set(file, (taken = new Set(reserved)));
    for (const symbol of group) {
      for (const facet of symbol.facets) {
        if (!facet.emit || facet.ir.modifiers.isAnonymousDefault) continue;
        const raw = facet.ir.dartName ?? facet.ir.name;
        if (!raw.startsWith("_")) {
          taken.add(raw);
          continue;
        }
        const list = byFile.get(file) ?? [];
        list.push({ fqn, facet, raw });
        byFile.set(file, list);
      }
    }
  }
  const renamed = new Map<SymbolFacet, string>();
  for (const [file, entries] of byFile) {
    const taken = takenByFile.get(file)!;
    entries.sort((a, b) => a.facet.origin.sourceOrder - b.facet.origin.sourceOrder || a.fqn.localeCompare(b.fqn));
    for (const { facet, raw } of entries) {
      const stem = spell(raw);
      let candidate = stem;
      let suffix = 2;
      while (taken.has(candidate)) candidate = `${stem}_${suffix++}`;
      taken.add(candidate);
      renamed.set(facet, candidate);
    }
  }
  return renamed;
}

/**
 * Read-only lookups over the linked program shared by every library the
 * backend renders. Built once per render from the owned `LinkedProgram`.
 */
export class ProgramIndex {
  /** The FQN of the declaration each type parameter belongs to, for rules that depend on what a bound names. */
  readonly paramOwners = new WeakMap<object, string>();
  private readonly targets = new Map<string, TypeTarget | null>();
  private readonly ownershipByFile = new Map<
    string,
    { owned: Map<string, SymbolFacet>; aliases: Map<SymbolFacet, string> }
  >();
  private filesIndex?: Map<string, (readonly Symbol[])[]>;
  private shapeList?: { fqn: string; facet: SymbolFacet }[];

  constructor(
    public readonly symbols: ReadonlyMap<string, readonly Symbol[]>,
    public readonly outputPathOfFile: ReadonlyMap<string, string>,
    private readonly naming?: TopLevelNaming,
    private readonly hasHostMapping: (identity: IRHostTypeIdentity) => boolean = defaultHostMapping,
  ) {}

  /**
   * The Dart name a top-level declaration facet is emitted under in this
   * output: the one answer the declaring library, its importers and every
   * barrel share.
   */
  dartNameOf(facet: SymbolFacet): string {
    return this.naming?.names.get(facet) ?? facet.ir.dartName ?? facet.ir.name;
  }

  /** The export names every library of the render agrees on (D-65). */
  get exports(): ExportNames {
    if (!this.naming?.exports) throw new Error("the program was indexed without its export names");
    return this.naming.exports;
  }

  /** The name of what a backend writes beside a declaration, such as its extension (D-67). */
  companionName(fqn: string | undefined, plain: string): string {
    return fqn === undefined ? plain : (this.naming?.exports?.companionName(this.writtenFor(fqn), plain) ?? plain);
  }

  /** The name of a typedef the linker made up, which may have given way to an exported one (D-67). */
  mintedName(file: string, allocated: string): string {
    return this.naming?.exports?.mintedName(file, allocated) ?? allocated;
  }

  /** The declaration an FQN stands for in this output: a private type may be the public one of its name (D-67). */
  private standsFor(fqn: string): string {
    return this.naming?.exports?.standsFor(fqn) ?? fqn;
  }

  /** Whether another declaration stands for this type, so it is not written. */
  isFolded(facet: SymbolFacet, fqn: string): boolean {
    return this.naming?.exports?.isFolded(fqn, facet) ?? false;
  }

  /** The emitted Dart type a resolved FQN names, if it emits one. */
  typeTarget(fqn: string): TypeTarget | undefined {
    if (this.targets.has(fqn)) return this.targets.get(fqn) ?? undefined;
    const target = this.computeTarget(fqn);
    this.targets.set(fqn, target ?? null);
    return target;
  }

  /** Every structural-shape interface in the program, computed once. */
  shapes(): { fqn: string; facet: SymbolFacet }[] {
    if (!this.shapeList) {
      this.shapeList = [];
      for (const [fqn, group] of this.symbols) {
        for (const symbol of group) {
          for (const facet of symbol.facets) {
            if (this.isFolded(facet, fqn)) continue;
            if (isShapeCandidate(facet, this.hasHostMapping)) this.shapeList.push({ fqn, facet });
          }
        }
      }
      this.shapeList.sort((a, b) => a.fqn.localeCompare(b.fqn));
    }
    return this.shapeList;
  }

  /**
   * The emitted type facet for an FQN: class, interface, enum or alias. An
   * augmentation of a platform type declares no type of its own (HD-22).
   */
  typeFacet(written: string): SymbolFacet | undefined {
    const fqn = this.standsFor(written);
    for (const symbol of this.symbols.get(fqn) ?? []) {
      const facet = symbol.facets.find(
        (candidate) =>
          candidate.emit &&
          (candidate.namespace === "type" || candidate.namespace === "both") &&
          !sdkAugmentation(candidate, this.hasHostMapping),
      );
      if (facet) return facet;
    }
    return undefined;
  }

  /**
   * The platform type a resolved FQN only augments (HD-22): a use of it is a
   * use of the SDK's type, which the project's extension adds members to.
   */
  augmentedHost(fqn: string): IRHostTypeIdentity | undefined {
    for (const symbol of this.symbols.get(fqn) ?? []) {
      for (const facet of symbol.facets) {
        const identity = sdkAugmentation(facet, this.hasHostMapping);
        if (identity) return identity;
      }
    }
    return undefined;
  }

  /**
   * `type EventParameters = { … }` hoists the literal as an anonymous
   * interface. When that alias is the literal's only user, the class is
   * emitted under the alias's name and the alias itself is not (js_facade_gen
   * §5.11). Returns the owning alias facet for such an anonymous FQN.
   */
  aliasOwnerOf(anonymousFQN: string): SymbolFacet | undefined {
    return this.ownership(sourceFileOfFQN(anonymousFQN)).owned.get(anonymousFQN);
  }

  /** The FQN a declaration is written for: a literal's class belongs to the alias that names it. */
  writtenFor(fqn: string): string {
    const owner = this.aliasOwnerOf(fqn);
    return (owner && this.ownership(owner.origin.filePath).aliases.get(owner)) ?? fqn;
  }

  /** Whether an alias facet is replaced by the class it names. */
  isOwningAlias(facet: SymbolFacet): boolean {
    return this.ownership(facet.origin.filePath).aliases.has(facet);
  }

  /**
   * Ownership is decided per file and lazily: an anonymous hoisted type can
   * only be referenced from its own file, so counting that file's uses is
   * enough, and incremental renders never walk unaffected files.
   */
  private ownership(file: string): { owned: Map<string, SymbolFacet>; aliases: Map<SymbolFacet, string> } {
    let entry = this.ownershipByFile.get(file);
    if (entry) return entry;
    entry = { owned: new Map(), aliases: new Map() };
    this.ownershipByFile.set(file, entry);
    const groups = this.groupsOfFile(file);
    const uses = new Map<string, number>();
    for (const group of groups) {
      for (const symbol of group) {
        for (const facet of symbol.facets) {
          forEachIRType(facet.ir, (type) => {
            const target = type.reference?.resolvedFQN;
            if (target) uses.set(target, (uses.get(target) ?? 0) + 1);
          });
        }
      }
    }
    for (const group of groups) {
      for (const symbol of group) {
        for (const facet of symbol.facets) {
          if (!facet.emit || facet.ir.kind !== IRDeclKind.TypeAlias) continue;
          const alias = facet.ir as IRTypeAlias;
          if (alias.typeParams.length > 0) continue;
          if (alias.type.kind !== TypeKind.TypeReference || alias.type.isNullable) continue;
          const target = alias.type.reference?.resolvedFQN;
          if (!target || uses.get(target) !== 1) continue;
          if (sourceFileOfFQN(target) !== file) continue;
          const anonymous = this.typeFacet(target);
          if (anonymous?.synthetic !== "anonymousType") continue;
          if (anonymous.ir.kind !== IRDeclKind.Interface) continue;
          entry.owned.set(target, facet);
          entry.aliases.set(facet, symbol.fqn);
        }
      }
    }
    return entry;
  }

  private groupsOfFile(file: string): (readonly Symbol[])[] {
    if (!this.filesIndex) {
      this.filesIndex = new Map();
      for (const [fqn, group] of this.symbols) {
        const owner = sourceFileOfFQN(fqn);
        const list = this.filesIndex.get(owner) ?? [];
        list.push(group);
        this.filesIndex.set(owner, list);
      }
    }
    return this.filesIndex.get(file) ?? [];
  }

  private computeTarget(written: string): TypeTarget | undefined {
    const fqn = this.standsFor(written);
    const facet = this.typeFacet(fqn);
    if (!facet) return undefined;
    if (facet.ir.kind === IRDeclKind.Enum) {
      return { kind: "enumValue", dartType: enumValueType(facet.ir as IREnum) };
    }
    const file = sourceFileOfFQN(fqn);
    if (!this.outputPathOfFile.has(file)) return undefined;
    const declaration = facet.ir as IRClass | IRInterface | IRTypeAlias;
    const owner = this.aliasOwnerOf(fqn);
    for (const parameter of declaration.typeParams ?? []) this.paramOwners.set(parameter, fqn);
    return {
      kind: "type",
      fqn,
      file,
      dartName: owner ? this.dartNameOf(owner) : this.dartNameOf(facet),
      typeParams: declaration.typeParams ?? [],
      facet,
    };
  }
}

/**
 * A named, non-generic, property-only object shape (an `@anonymous`
 * interface): TypeScript accepts any value with those properties, so classes
 * that structurally provide them are emitted as implementing it (structural
 * conformance, `E-43`).
 */
export function isShapeCandidate(
  facet: SymbolFacet,
  hasHostMapping: (identity: IRHostTypeIdentity) => boolean = defaultHostMapping,
): boolean {
  if (!facet.emit || facet.synthetic || facet.namespace !== "type") return false;
  if (sdkAugmentation(facet, hasHostMapping)) return false;
  if (facet.ir.kind !== IRDeclKind.Interface) return false;
  const shape = facet.ir as IRInterface;
  if (shape.typeParams.length > 0) return false;
  if (shape.methods.length > 0 || shape.callSignatures.length > 0) return false;
  if (shape.constructSignatures.length > 0 || shape.indexSignatures.length > 0) return false;
  if (shape.setAccessors.length > 0) return false;
  const members = [...shape.properties, ...shape.getAccessors].filter((member) => !member.isStatic);
  return members.length >= 2 && members.length === shape.properties.length + shape.getAccessors.length;
}

/**
 * The lib type a global declaration adds members to, when the backend lowers it
 * to a Dart SDK type from either of its tables, or to the generated `JSDate`
 * (HD-22, HD-23, HD-24): such a declaration becomes an extension on that type
 * and no Dart type of its own.
 * It is an interface, or the class the semantic pass built from the interface
 * and its value companion. A lib type with no Dart type is not covered; its
 * project declaration is an ordinary global.
 */
function defaultHostMapping(identity: IRHostTypeIdentity): boolean {
  return sdkMapping(identity) !== undefined;
}

export function sdkAugmentation(
  facet: SymbolFacet,
  hasHostMapping: (identity: IRHostTypeIdentity) => boolean = defaultHostMapping,
): IRHostTypeIdentity | undefined {
  if (!facet.emit) return undefined;
  if (facet.ir.kind !== IRDeclKind.Interface && facet.ir.kind !== IRDeclKind.Class) return undefined;
  const identity = (facet.ir as IRInterface | IRClass).hostAugmentation;
  return identity && hasHostMapping(identity) ? identity : undefined;
}

export function enumValueType(declaration: IREnum): "num" | "String" | "Object" {
  const kinds = new Set(
    declaration.members.map((member) => {
      const initializer = member.initializer;
      const value =
        initializer.kind === "number" || initializer.kind === "string"
          ? initializer.value
          : initializer.computedValue;
      if (typeof value === "string") return "String";
      if (typeof value === "number" || initializer.kind === "implicit") return "num";
      return "Object";
    }),
  );
  if (kinds.size === 0) return "num";
  if (kinds.size === 1) return [...kinds][0] as "num" | "String" | "Object";
  return "Object";
}

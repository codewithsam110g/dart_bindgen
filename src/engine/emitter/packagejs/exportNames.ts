import { Symbol, SymbolFacet } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { localPathOf, ModuleExportNames } from "@/symbol/exports";
import { IRClass } from "@ir/class";
import { IRDeclKind } from "@ir/declaration";
import { IRInterface } from "@ir/interface";
import { legalDartName } from "@engine/semantic/keywords";
import { generatedCompanionNames } from "@engine/semantic/names";
import { LinkedProgram } from "@engine/phase/linkerPhase";

interface Exposure {
  /** The other name and the declaration, unless it is exported under its own. */
  alias?: { fqn: string; name: string };
  libraries: Set<string>;
}

/**
 * Who exports what, for the names a backend makes up (D-65).
 *
 * TypeScript has one name where Dart needs several: the overloads of `g` are
 * `g_1`, `g_2`, or `g_click` after a literal, and those of `export { f as g }`
 * likewise. Such a name gives way to every name TypeScript knows, in every
 * library that exports the overload: Dart leaves out a name two exports give,
 * so a real export would disappear behind a made-up one. One declaration has
 * one set of names, whichever library it is reached through, so the names are
 * settled over the whole program, once per render.
 */
export class ExportNames {
  private readonly real = new Map<string, Set<string>>();
  private readonly everything = new Map<string, Set<string>>();
  private readonly aliases = new Map<string, ReadonlyMap<SymbolFacet, string>>();
  private exposed?: Map<string, Exposure>;

  constructor(
    private readonly program: LinkedProgram,
    /** The files that become libraries. */
    private readonly files: Iterable<string>,
    /** The Dart name each declaration has before this pass. */
    private readonly dartNameOf: (facet: SymbolFacet) => string,
  ) {}

  namesOf(file: string): ModuleExportNames {
    return this.program.moduleExports.namesOf(file);
  }

  /** The TypeScript name a declaration's own library writes it under (HD-18). */
  ownNameOf(fqn: string, facet: SymbolFacet): string {
    return this.program.moduleExports.aliasOnly.get(fqn) ?? facet.ir.name;
  }

  /**
   * The TypeScript name the Dart names of a declaration are written for: the
   * one its own library has it under. None for a namespace's member, which has
   * no name of its own there.
   */
  writtenAs(fqn: string): string | undefined {
    const facet = this.program.symbols.get(fqn)?.[0]?.facets[0];
    return facet && localPathOf(facet)?.length === 1 ? this.ownNameOf(fqn, facet) : undefined;
  }

  /**
   * The name of every overload, under its own TypeScript name and under each
   * one an export list gives it (`aliasNames`). `keyed` is the name after a
   * literal the backend would like (D-57); `keyOf` the literal's key.
   *
   * One pass over all of them: a name is free when no library the overload is
   * seen in has it from TypeScript, nor from an overload named before. The
   * exported ones come first, so an overload nobody can import gives way. The
   * order is the FQNs', not the program's, which a watch session builds up
   * differently (D-16).
   */
  settle(
    keyed: (facet: SymbolFacet) => string | undefined = () => undefined,
    keyOf: (facet: SymbolFacet) => string | undefined = () => undefined,
  ): Map<SymbolFacet, string> {
    const settled = new Map<SymbolFacet, string>();
    const madeUp = new Map<string, Set<string>>();
    const isFree = (name: string, libraries: ReadonlySet<string>) =>
      [...libraries].every((file) => !this.realNames(file).has(name) && !madeUp.get(file)?.has(name));
    const choose = (libraries: ReadonlySet<string>, wanted: string | undefined, numbered: string): string => {
      let name = [wanted, numbered].find((each) => each !== undefined && isFree(each, libraries));
      if (name === undefined) {
        const taken = [...libraries].map((file) => this.allNames(file));
        for (let suffix = 2; name === undefined; suffix++) {
          const candidate = `${numbered}_${suffix}`;
          if (isFree(candidate, libraries) && !taken.some((names) => names.has(candidate))) name = candidate;
        }
      }
      for (const file of libraries) madeUp.set(file, (madeUp.get(file) ?? new Set<string>()).add(name));
      return name;
    };
    const exposures = this.exposures();
    const own: string[] = [];
    for (const [fqn, group] of this.program.symbols) if (group[0] && overloadsOf(group[0]).length > 1) own.push(fqn);
    own.sort();
    const nameOwn = (fqn: string) => {
      const libraries = new Set([sourceFileOfFQN(fqn), ...(exposures.get(fqn)?.libraries ?? [])]);
      for (const facet of overloadsOf(this.program.symbols.get(fqn)![0])) {
        if (facet.emit) settled.set(facet, choose(libraries, keyed(facet), this.dartNameOf(facet)));
      }
    };
    own.filter((fqn) => exposures.has(fqn)).forEach(nameOwn);
    for (const [key, { alias, libraries }] of [...exposures].sort(([a], [b]) => (a < b ? -1 : 1))) {
      if (!alias) continue;
      const symbol = this.program.symbols.get(alias.fqn)![0];
      const names = new Map<SymbolFacet, string>();
      overloadsOf(symbol).forEach((facet, position) => {
        const base = publicBase(symbol, facet, alias.name);
        const literal = keyOf(facet);
        names.set(facet, choose(libraries, literal === undefined ? undefined : `${base}_${literal}`, `${base}_${position + 1}`));
      });
      this.aliases.set(key, names);
    }
    own.filter((fqn) => !exposures.has(fqn)).forEach(nameOwn);
    for (const [facet, name] of this.yielding(madeUp)) settled.set(facet, name);
    return settled;
  }

  /**
   * New names for values a library does not export under their own name (at
   * all, or only as `default` or in a namespace) where it exports another
   * declaration under that name, from a star or a list. Dart has no unexported
   * top-level name, and one the library declares hides any other, so the
   * declaration gives way. A type keeps its name: signatures users read are
   * written with it.
   */
  private yielding(madeUp: ReadonlyMap<string, ReadonlySet<string>>): Map<SymbolFacet, string> {
    const renamed = new Map<SymbolFacet, string>();
    for (const file of this.files) {
      const table = this.namesOf(file).names;
      const hidden = this.declarationsOf(file).filter(
        ([fqn, symbol]) =>
          !symbol.minted &&
          overloadsOf(symbol).length < 2 &&
          symbol.facets.some((facet) => facet.namespace !== "type") &&
          // An augmentation declares no name.
          !symbol.facets.some((facet) => (facet.ir as IRInterface | IRClass).hostAugmentation) &&
          (isScoped(symbol) || !table.get(this.ownNameOf(fqn, symbol.facets[0]))?.includes(fqn)),
      );
      if (table.size === 0 || hidden.length === 0) continue;
      const exported = new Set<string>();
      for (const [name, fqns] of table) {
        for (const fqn of fqns) {
          const symbol = this.program.symbols.get(fqn)?.[0];
          if (!symbol || name === "default" || isScoped(symbol) || overloadsOf(symbol).length > 1) continue;
          for (const facet of symbol.facets) if (facet.emit) exported.add(publicBase(symbol, facet, name));
        }
      }
      const taken = new Set([...this.allNames(file), ...(madeUp.get(file) ?? [])]);
      for (const [, symbol] of hidden) {
        for (const facet of symbol.facets) {
          const name = this.dartNameOf(facet);
          if (!facet.emit || !exported.has(name)) continue;
          let suffix = 2;
          while (taken.has(`${name}_${suffix}`)) suffix++;
          taken.add(`${name}_${suffix}`);
          renamed.set(facet, `${name}_${suffix}`);
        }
      }
    }
    return renamed;
  }

  /** The names `settle` gave a declaration's overloads under another public name (`export { f as g }`). */
  aliasNames(fqn: string, publicName: string): ReadonlyMap<SymbolFacet, string> | undefined {
    return this.aliases.get(exposureKey(fqn, publicName));
  }

  /** The libraries that export an overloaded function: by FQN under its own names, by `exposureKey` under another. */
  private exposures(): Map<string, Exposure> {
    if (this.exposed) return this.exposed;
    const exposed = (this.exposed = new Map<string, Exposure>());
    for (const file of this.files) {
      for (const [name, fqn, symbol] of this.exported(file)) {
        if (overloadsOf(symbol).length < 2) continue;
        const keeps = this.keepsNames(fqn, symbol, name);
        const key = keeps ? fqn : exposureKey(fqn, name);
        const exposure = exposed.get(key) ?? { ...(keeps ? {} : { alias: { fqn, name } }), libraries: new Set<string>() };
        exposure.libraries.add(file);
        exposed.set(key, exposure);
      }
    }
    return exposed;
  }

  /** Whether exporting `fqn` as `name` leaves it the names its own library wrote. */
  keepsNames(fqn: string, symbol: Symbol, name: string): boolean {
    const facet = symbol.facets[0];
    return name === "default" || (localPathOf(facet)?.length ?? 1) > 1 || name === this.ownNameOf(fqn, facet);
  }

  private *exported(file: string): Generator<[name: string, fqn: string, symbol: Symbol]> {
    const { names, ambient } = this.namesOf(file);
    for (const table of [names, ...ambient]) {
      for (const [name, fqns] of table) {
        for (const fqn of fqns) {
          const symbol = this.program.symbols.get(fqn)?.[0];
          if (symbol) yield [name, fqn, symbol];
        }
      }
    }
  }

  /** The top-level Dart names of a library that TypeScript gave it: declared, listed or through `export *`. */
  private realNames(file: string): ReadonlySet<string> {
    return this.collect(this.real, file, false);
  }

  /** `realNames`, and the made-up ones. */
  private allNames(file: string): ReadonlySet<string> {
    return this.collect(this.everything, file, true);
  }

  private declaredIn?: Map<string, [fqn: string, symbol: Symbol][]>;

  private declarationsOf(file: string): readonly [fqn: string, symbol: Symbol][] {
    if (!this.declaredIn) {
      this.declaredIn = new Map();
      for (const [fqn, group] of this.program.symbols) {
        const owner = sourceFileOfFQN(fqn);
        const list = this.declaredIn.get(owner) ?? [];
        for (const symbol of group) list.push([fqn, symbol]);
        this.declaredIn.set(owner, list);
      }
    }
    return this.declaredIn.get(file) ?? [];
  }

  private collect(memo: Map<string, Set<string>>, file: string, madeUp: boolean): ReadonlySet<string> {
    const cached = memo.get(file);
    if (cached) return cached;
    const names = new Set<string>();
    memo.set(file, names);
    const isMadeUp = (symbol: Symbol, facet: SymbolFacet) =>
      facet.ir.kind === IRDeclKind.Function && overloadsOf(symbol).length > 1;
    for (const [, symbol] of this.declarationsOf(file)) {
      for (const facet of symbol.facets) {
        if (!facet.emit || (!madeUp && isMadeUp(symbol, facet))) continue;
        const name = this.dartNameOf(facet);
        names.add(name);
        for (const companion of generatedCompanionNames(facet, name)) names.add(companion);
      }
    }
    for (const [name, fqn, symbol] of this.exported(file)) {
      const keeps = this.keepsNames(fqn, symbol, name);
      for (const facet of symbol.facets) {
        if (!facet.emit) continue;
        if (!isMadeUp(symbol, facet)) {
          // A star brings the library's own spelling, a list the exported one.
          if (keeps) names.add(this.dartNameOf(facet));
          if (name !== "default" && (localPathOf(facet)?.length ?? 1) === 1) names.add(publicBase(symbol, facet, name));
        } else if (madeUp) {
          names.add(
            keeps ? this.dartNameOf(facet) : `${publicBase(symbol, facet, name)}_${overloadsOf(symbol).indexOf(facet) + 1}`,
          );
        }
      }
    }
    return names;
  }
}

/** A namespace's member, or an ambient module's: a top-level Dart name, but none its file exports. */
function isScoped(symbol: Symbol): boolean {
  return (localPathOf(symbol.facets[0])?.length ?? 1) > 1 || symbol.facets[0].origin.scopes.length > 0;
}

function exposureKey(fqn: string, name: string): string {
  return `${fqn}\u0000${name}`;
}

/** The overloads of a function, in source order: more than one means Dart needs made-up names. */
export function overloadsOf(symbol: Symbol): SymbolFacet[] {
  return symbol.facets
    .filter((facet) => facet.ir.kind === IRDeclKind.Function)
    .sort((a, b) => a.origin.sourceOrder - b.origin.sourceOrder);
}

/** Dart has no `default` identifier; Dart cannot rename on export (HD-18). */
function valuePrefix(name: string): string {
  return name.startsWith("JS$") ? name : `JS$${name}`;
}

/** The spelling the semantic pass gives a declaration of a TypeScript public name, before any overload suffix. */
export function publicBase(symbol: Symbol, facet: SymbolFacet, publicName: string): string {
  const legal = legalDartName(publicName, facet.namespace === "value" ? "value" : "type");
  const dual =
    symbol.facets.some((each) => each.namespace === "type") && symbol.facets.some((each) => each.namespace === "value");
  return dual && facet.namespace === "value" ? valuePrefix(legal) : legal;
}

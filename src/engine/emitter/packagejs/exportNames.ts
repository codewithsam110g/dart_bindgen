import { isGloballyVisible, Symbol, SymbolFacet } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { localPathOf, ModuleExportNames } from "@/symbol/exports";
import { IRClass } from "@ir/class";
import { IRDeclKind } from "@ir/declaration";
import { IRInterface } from "@ir/interface";
import { legalDartName } from "@engine/semantic/keywords";
import { identicalDeclarations } from "@engine/semantic/identity";
import { dartScopeSegments, generatedCompanionNames, isClassBesideValue } from "@engine/semantic/names";
import { LinkedProgram } from "@engine/phase/linkerPhase";

interface Exposure {
  /** The other name and the declaration, unless it is exported under its own. */
  alias?: { fqn: string; name: string };
  libraries: Set<string>;
}

/** What `ExportNames` decided about one name, for the cache key of a watch session (D-16). */
type Decision = [fqn: string, namespace: string, name: string];

/** The name a private declaration does not have, and whether an export has it. */
interface GaveWay {
  name: string;
  isExported: boolean;
}

/** What a private declaration's name ends with where a public one has the name (D-67). */
const PRIVATE = "$private";

/**
 * Who exports what, for the names a backend makes up (D-65) and the ones a
 * library's own declarations take from an export (D-67).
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
  private readonly claims = new Map<string, ReadonlyMap<string, readonly SymbolFacet[]>>();
  /** What `settle` made of a declaration's name, where that is not the name it had. */
  private settled = new Map<SymbolFacet, string>();
  private madeUp: ReadonlyMap<string, ReadonlySet<string>> = new Map();
  /** A private type that is the public one of its name (D-67): the declaration that stands for it, by FQN. */
  private folded = new Map<string, string>();
  /** The public name each `$private` declaration gave way to. */
  private readonly gaveWay = new Map<SymbolFacet, GaveWay>();
  private readonly companions = new Map<string, string>();
  private readonly decisions: Decision[] = [];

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
    this.settled = settled;
    this.madeUp = madeUp;
    this.yieldToPublic();
    return settled;
  }

  /** The name a declaration has now. */
  private nameNow(facet: SymbolFacet): string {
    return this.settled.get(facet) ?? this.dartNameOf(facet);
  }

  /**
   * The Dart names TypeScript's exports have in a library, each with the
   * declarations it stands for (D-67): declared here, listed, or from a star.
   * Overloads are left out, whose names are made up, and so is a namespace's
   * member, except where `export =` makes it an export of its own.
   */
  private claimsOf(file: string): ReadonlyMap<string, readonly SymbolFacet[]> {
    const cached = this.claims.get(file);
    if (cached) return cached;
    const claims = new Map<string, SymbolFacet[]>();
    this.claims.set(file, claims);
    const assigned = this.assignedIn(file);
    const add = (name: string, facet: SymbolFacet) => {
      const list = claims.get(name) ?? [];
      if (!list.includes(facet)) claims.set(name, [...list, facet]);
    };
    for (const [name, fqns] of this.namesOf(file).names) {
      if (name === "default") continue;
      for (const fqn of fqns) {
        const symbol = this.program.symbols.get(fqn)?.[0];
        if (!symbol) continue;
        // Of a namespace, only what `export =` exposes by its own name, and not where the assigned one has the name too.
        const isExposed =
          assigned.isWhole && !assigned.names.has(name) && symbol.facets[0].ir.name === name && localPathOf(symbol.facets[0])?.length === assigned.depth;
        if (isScoped(symbol) && !isExposed) continue;
        for (const facet of symbol.facets) {
          if (facet.emit && !isMadeUp(symbol, facet) && !augmentsHost(facet)) add(publicBase(symbol, facet, name), facet);
        }
      }
    }
    // A file of ambient modules is one library: the first of them to export a name has it, or the one that has it now.
    // A global declaration is as public as they are, and is not written in a module.
    const globals = new Set(
      this.namesOf(file).ambient.length === 0
        ? []
        : this.declarationsOf(file).flatMap(([, symbol]) =>
            symbol.facets.filter((facet) => facet.emit && !symbol.minted && !facet.synthetic && isGloballyVisible(facet)).map((facet) => this.dartNameOf(facet)),
          ),
    );
    for (const table of this.namesOf(file).ambient) {
      for (const [name, fqns] of table) {
        if (name === "default") continue;
        for (const facet of fqns.flatMap((fqn) => this.ownFacets(fqn))) {
          const base = publicBase(facet.symbol, facet.facet, name);
          if (globals.has(base)) continue;
          const holder = claims.get(base);
          if (!holder) claims.set(base, [facet.facet]);
          else if (this.nameNow(facet.facet) === base && holder.every((each) => this.nameNow(each) !== base)) claims.set(base, [facet.facet]);
        }
      }
    }
    return claims;
  }

  /** The declarations an ambient module's own name stands for: not a namespace's members, nor overloads. */
  private ownFacets(fqn: string): { symbol: Symbol; facet: SymbolFacet }[] {
    const symbol = this.program.symbols.get(fqn)?.[0];
    if (!symbol || localPathOf(symbol.facets[0])?.length !== 1) return [];
    return symbol.facets
      .filter((facet) => facet.emit && !isMadeUp(symbol, facet) && !augmentsHost(facet))
      .map((facet) => ({ symbol, facet }));
  }

  /**
   * What `export = X` and `export default X` name in a file, and the names those have. With `export = X`, a member
   * of `X` that its module exports has a path of `depth` segments.
   */
  private assignedIn(file: string): { fqns: ReadonlySet<string>; names: ReadonlySet<string>; isWhole: boolean; depth: number } {
    const records = (this.program.moduleExports.byFile.get(file) ?? []).flatMap((record) => (record.kind === "assignment" ? [record] : []));
    const whole = records.find((record) => !record.isDefault);
    const fqns = new Set(records.flatMap((record) => record.targets));
    const heads = [...fqns].map((fqn) => this.program.symbols.get(fqn)?.[0]).filter((symbol) => symbol && !isScoped(symbol));
    return {
      fqns,
      names: new Set(heads.map((symbol) => symbol!.facets[0].ir.name)),
      isWhole: whole !== undefined,
      depth: (whole?.expression.split(".").length ?? 0) + 1,
    };
  }

  /** Every Dart name a library's exports have, for what the backend names while it writes. */
  publicNamesOf(file: string): ReadonlySet<string> {
    return new Set(this.claimsOf(file).keys());
  }

  /**
   * Gives every name a library exports to the declaration TypeScript exports
   * under it (D-67). Dart has no unexported top-level name, and one a library
   * declares hides any other, so whatever else the library writes gives way:
   * a private type that is the public one is not written, any other private
   * declaration is `Name$private`, a namespace's member is qualified, and what
   * has no name in TypeScript takes a number.
   */
  private yieldToPublic(): void {
    // Which private types are the public ones, over the whole program: they may use each other.
    const pairs = new Map<string, string>();
    const files = [...this.files].filter((file) => this.claimsOf(file).size > 0);
    const libraries = new Set(this.files);
    for (const file of files) {
      const { names } = this.namesOf(file);
      const exported = new Set([...names.values()].flat());
      for (const [fqn, symbol] of this.declarationsOf(file)) {
        const type = symbol.facets.find((facet) => facet.emit && facet.namespace === "type" && !facet.synthetic);
        if (!type || symbol.minted || isScoped(symbol) || augmentsHost(type) || exported.has(fqn)) continue;
        for (const target of names.get(type.ir.name) ?? []) {
          const facet = this.program.symbols.get(target)?.[0]?.facets.find((each) => each.emit && each.namespace === "type");
          if (facet && !augmentsHost(facet) && libraries.has(sourceFileOfFQN(target))) pairs.set(fqn, target);
        }
      }
    }
    if (pairs.size > 0) this.folded = identicalDeclarations(this.program.symbols, pairs);
    for (const [from, to] of this.folded) this.decisions.push([from, "=", to]);
    for (const file of files) this.yieldIn(file);
    this.decisions.sort((a, b) => (a.join("\u0000") < b.join("\u0000") ? -1 : 1));
  }

  private yieldIn(file: string): void {
    const claims = this.claimsOf(file);
    const exported = new Set([...this.namesOf(file).names.values()].flat());
    const assigned = this.assignedIn(file);
    const declared = this.declarationsOf(file)
      .flatMap(([fqn, symbol]) => symbol.facets.map((facet) => ({ fqn, symbol, facet })))
      // An augmentation declares no name.
      .filter(({ facet }) => facet.emit && !augmentsHost(facet))
      .sort(
        (a, b) =>
          a.facet.origin.sourceOrder - b.facet.origin.sourceOrder ||
          compare(a.fqn, b.fqn) ||
          compare(this.dartNameOf(a.facet), this.dartNameOf(b.facet)),
      );
    const rename = (fqn: string, facet: SymbolFacet, name: string) => {
      this.settled.set(facet, name);
      this.decisions.push([fqn, facet.namespace, name]);
    };
    const holds = (facet: SymbolFacet) => claims.get(this.nameNow(facet))?.includes(facet) ?? false;

    // An exported declaration that lost its name inside the file gets it back.
    const held = new Set(declared.filter(({ facet }) => holds(facet)).map(({ facet }) => this.nameNow(facet)));
    for (const { fqn, symbol, facet } of declared) {
      const name = publicBase(symbol, facet, this.ownNameOf(fqn, facet));
      if (holds(facet) || held.has(name) || !claims.get(name)?.includes(facet)) continue;
      held.add(name);
      rename(fqn, facet, name);
    }

    /** What an exported declaration may write beside itself (`PointExtension`). */
    const reserved = new Set(
      declared.filter(({ facet }) => holds(facet)).flatMap(({ facet }) => generatedCompanionNames(facet, this.nameNow(facet))),
    );
    const taken = new Set([...claims.keys(), ...reserved, ...(this.madeUp.get(file) ?? [])]);
    for (const { facet } of declared) {
      taken.add(this.nameNow(facet));
      for (const companion of generatedCompanionNames(facet, this.nameNow(facet))) taken.add(companion);
    }
    const isFree = (facet: SymbolFacet, name: string) =>
      !taken.has(name) && generatedCompanionNames(facet, name).every((companion) => !taken.has(companion));
    for (const { fqn, symbol, facet } of declared) {
      if (holds(facet) || this.isFolded(fqn, facet) || isMadeUp(symbol, facet)) continue;
      const now = this.nameNow(facet);
      const isPrivate = !symbol.minted && !facet.synthetic && !isScoped(symbol) && !exported.has(fqn) && !assigned.fqns.has(fqn);
      const plain = isPrivate ? publicBase(symbol, facet, this.ownNameOf(fqn, facet)) : now;
      // A private one may have a number already, which tells a reader nothing: from a public declaration of its
      // file, or because its name was kept for something written beside another declaration.
      const isKept = now !== plain && !claims.has(plain) && !declared.some((each) => this.nameNow(each.facet) === plain);
      if (!claims.has(now) && !(now !== plain && claims.has(plain)) && !isKept) continue;
      const base = isPrivate ? `${plain}${PRIVATE}` : now;
      const candidates = isPrivate ? [base] : symbol.minted || facet.synthetic ? [] : qualifiedNames(facet, now);
      let name = candidates.find((candidate) => isFree(facet, candidate));
      for (let suffix = 2; name === undefined; suffix++) {
        if (isFree(facet, `${base}_${suffix}`)) name = `${base}_${suffix}`;
      }
      taken.add(name);
      for (const companion of generatedCompanionNames(facet, name)) taken.add(companion);
      rename(fqn, facet, name);
      if (isPrivate) this.gaveWay.set(facet, { name: this.ownNameOf(fqn, facet), isExported: !isKept });
    }
  }

  /** Whether a declaration's type is not written, because a public one stands for it. */
  isFolded(fqn: string, facet: SymbolFacet): boolean {
    return facet.namespace === "type" && this.folded.has(fqn);
  }

  /** The declaration that stands for a type in the output: itself, unless it is folded. */
  standsFor(fqn: string): string {
    return this.folded.get(fqn) ?? fqn;
  }

  private readonly mintedNames = new Map<string, ReadonlyMap<string, string>>();

  /** The name of a typedef the linker made up in a file, by the one it was allocated. */
  mintedName(file: string, allocated: string): string {
    let names = this.mintedNames.get(file);
    if (!names) {
      names = new Map(
        this.declarationsOf(file).flatMap(([, symbol]) =>
          symbol.minted ? symbol.facets.map((facet): [string, string] => [this.dartNameOf(facet), this.nameNow(facet)]) : [],
        ),
      );
      this.mintedNames.set(file, names);
    }
    return names.get(allocated) ?? allocated;
  }

  /** The public name a private declaration gave way to, for its doc comment. */
  gaveWayTo(facet: SymbolFacet): GaveWay | undefined {
    return this.gaveWay.get(facet);
  }

  /**
   * The name of something the backend writes beside a declaration (its
   * extension, a top-level static): `plain`, unless that is a name one of the
   * libraries that export the declaration has from TypeScript; then the next
   * free number.
   */
  companionName(fqn: string, plain: string): string {
    const key = exposureKey(fqn, plain);
    const cached = this.companions.get(key);
    if (cached !== undefined) return cached;
    const libraries = this.librariesOf(fqn);
    let name = plain;
    if (libraries.some((file) => this.claimsOf(file).has(plain))) {
      const own = this.declarationsOf(sourceFileOfFQN(fqn)).flatMap(([, symbol]) =>
        symbol.facets.filter((facet) => facet.emit).map((facet) => this.nameNow(facet)),
      );
      const isFree = (each: string) =>
        !own.includes(each) && libraries.every((file) => !this.claimsOf(file).has(each) && !this.madeUp.get(file)?.has(each));
      for (let suffix = 2; name === plain || !isFree(name); suffix++) name = `${plain}_${suffix}`;
    }
    this.companions.set(key, name);
    return name;
  }

  private exportedBy?: Map<string, string[]>;

  /** The library that declares it, and every one that exports it. */
  private librariesOf(fqn: string): readonly string[] {
    if (!this.exportedBy) {
      this.exportedBy = new Map();
      for (const file of this.files) {
        for (const each of new Set([...this.namesOf(file).names.values()].flat())) {
          const list = this.exportedBy.get(each);
          if (list) list.push(file);
          else this.exportedBy.set(each, [file]);
        }
      }
    }
    return [...new Set([sourceFileOfFQN(fqn), ...(this.exportedBy.get(fqn) ?? [])])];
  }

  /**
   * What one library's text takes from this pass, for a watch session's cache:
   * the names its own exports take, and those that push aside something written
   * beside one of its declarations. A renamed or folded type may be written in
   * any library, by a signature or by a member restated from another file, so
   * those are compared beside it (`decisionKey`).
   */
  keyOf(file: string): string {
    const beside = this.declarationsOf(file).flatMap(([fqn, symbol]) =>
      symbol.facets
        .filter((facet) => facet.emit && facet.namespace !== "value")
        .flatMap((facet) => {
          const stem = this.nameNow(facet);
          return this.librariesOf(fqn).flatMap((each) =>
            each === file ? [] : (this.claimsByStem(each).get(stem) ?? []).map((name) => `${stem} ${name}`),
          );
        }),
    );
    return JSON.stringify([[...this.claimsOf(file).keys()].sort(), beside.sort()]);
  }

  private decided?: string;

  /** The renamed and folded declarations of the whole program: one string, which every library of a render shares. */
  get decisionKey(): string {
    return (this.decided ??= JSON.stringify(this.decisions));
  }

  private readonly stems = new Map<string, Map<string, string[]>>();

  /** The names a library exports by what they would be written beside: `Point` for `PointExtension` and `Point_zero`. */
  private claimsByStem(file: string): ReadonlyMap<string, readonly string[]> {
    const cached = this.stems.get(file);
    if (cached) return cached;
    const stems = new Map<string, string[]>();
    this.stems.set(file, stems);
    for (const name of this.claimsOf(file).keys()) {
      const add = (stem: string) => stems.set(stem, [...(stems.get(stem) ?? []), name]);
      for (let at = name.indexOf("_", 1); at > 0; at = name.indexOf("_", at + 1)) add(name.slice(0, at));
      for (const suffix of ["Extension", "Augment"]) if (name.endsWith(suffix)) add(name.slice(0, -suffix.length));
    }
    return stems;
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

/** A member of a platform type: it adds to a type and declares none. */
function augmentsHost(facet: SymbolFacet): boolean {
  return (facet.ir as IRInterface | IRClass).hostAugmentation !== undefined;
}

/** One of several overloads: its Dart name has a number or a key, and is never TypeScript's. */
function isMadeUp(symbol: Symbol, facet: SymbolFacet): boolean {
  return facet.ir.kind === IRDeclKind.Function && overloadsOf(symbol).length > 1;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The names a scoped declaration may take instead of `name`: with its innermost scope, then with more of them. */
function qualifiedNames(facet: SymbolFacet, name: string): string[] {
  const scopes = dartScopeSegments(facet);
  return scopes.map((_, position) => legalDartName(`${scopes.slice(-position - 1).join("_")}_${name}`, "type"));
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
    isClassBesideValue(symbol) ||
    (symbol.facets.some((each) => each.namespace === "type") && symbol.facets.some((each) => each.namespace === "value"));
  return dual && facet.namespace === "value" ? valuePrefix(legal) : legal;
}

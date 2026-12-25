import { Symbol, SymbolFacet } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { localPathOf } from "@/symbol/exports";
import { IRClass } from "@ir/class";
import { IRInterface } from "@ir/interface";
import { basename } from "../../../paths";
import { BackendDiagnostic, SUPPORT_LIBRARY } from "../backend";
import { overloadsOf, publicBase } from "./exportNames";
import type { LibraryDraft } from "./index";
import type { ProgramIndex } from "./program";

/** What a top-level name of a finished library binds. */
interface Bound {
  /** The library that writes it. */
  file: string;
  /** The declaration it stands for; none for a helper of the backend's own. */
  fqn?: string;
  /** The TypeScript name it is written for, where an export list gave it one. */
  as?: string;
}

const EXPORT_LINE = /^export '([^']+)'(?: show ([^;]+?))?(?: hide ([^;]+))?;$/;

/**
 * Follows every name a module exports in TypeScript through the finished
 * libraries to a declaration, and reports each one that does not lead to its
 * own (D-67). It reads what was written, the names and the `show` and `hide`
 * lists, and applies Dart's rules to them, so it sees a mistake of the plan
 * that made them.
 *
 * What the output leaves out for a reason of its own is not reported: a
 * declaration no library writes a name for (its own diagnostic says why) and an
 * addition to a platform type, which has no name. A namespace has no Dart name
 * either: it is reached when one of its members is.
 */
export function reachabilityDiagnostics(
  drafts: ReadonlyMap<string, LibraryDraft>,
  exportLines: ReadonlyMap<string, readonly string[]>,
  index: ProgramIndex,
): Map<string, BackendDiagnostic[]> {
  const visible = visibleNames(drafts, exportLines);
  const found = new Map<string, BackendDiagnostic[]>();
  for (const file of drafts.keys()) {
    if (file === SUPPORT_LIBRARY) continue;
    const names = visible.get(file)!;
    const leadsTo = new Map<string, Bound[]>();
    for (const bounds of names.values()) {
      const [bound] = bounds;
      if (bounds.length === 1 && bound.fqn !== undefined) leadsTo.set(bound.fqn, [...(leadsTo.get(bound.fqn) ?? []), bound]);
    }
    const { names: exported, ambient } = index.exports.namesOf(file);
    const missing = (name: string, fqns: readonly string[], isAmbient: boolean): string | undefined => {
      const written = fqns.flatMap((fqn) => {
        const symbol = index.symbols.get(fqn)?.[0];
        const count = drafts.get(sourceFileOfFQN(fqn))?.declarations.bySymbol.get(fqn)?.size ?? 0;
        return symbol && count > 0 ? [{ fqn, symbol, count }] : [];
      });
      const own = written.filter(({ symbol }) => localPathOf(symbol.facets[0])?.length === 1);
      if (written.length === 0) return undefined;
      // Under `default`, in an ambient module and in a namespace a declaration keeps the name its library gave it.
      if (own.length === 0 || name === "default" || isAmbient) {
        return written.some(({ fqn }) => leadsTo.has(fqn)) ? undefined : name;
      }
      for (const { fqn, symbol } of own) {
        const overloads = overloadsOf(symbol).filter((facet) => facet.emit);
        for (const facet of symbol.facets) {
          if (!facet.emit || augmentsHost(facet) || (overloads.length > 1 && overloads.includes(facet))) continue;
          const expected = publicBase(symbol, facet, name);
          const bounds = names.get(expected) ?? [];
          if (bounds.length !== 1 || bounds[0].fqn !== fqn) return expected;
        }
        if (overloads.length > 1 && !hasOverloads(name, fqn, overloads.length, symbol, leadsTo.get(fqn) ?? [], index)) return name;
      }
      return undefined;
    };
    const diagnostics: BackendDiagnostic[] = [];
    for (const [table, isAmbient] of [[exported, false], ...ambient.map((each) => [each, true])] as [typeof exported, boolean][]) {
      for (const [name, fqns] of table) {
        const expected = missing(name, fqns, isAmbient);
        if (expected === undefined) continue;
        diagnostics.push({
          code: "EXPORT_NOT_REACHABLE",
          file,
          name,
          message: `${basename(file)} exports ${name}, but ${expected} in its Dart library is ${describe(names.get(expected) ?? [], index)}`,
        });
      }
    }
    if (diagnostics.length > 0) found.set(file, diagnostics.sort((a, b) => (a.name < b.name ? -1 : 1)));
  }
  return found;
}

/** Whether as many names lead to a function under this TypeScript name as it has overloads. */
function hasOverloads(
  name: string,
  fqn: string,
  count: number,
  symbol: Symbol,
  bounds: readonly Bound[],
  index: ProgramIndex,
): boolean {
  const keeps = index.exports.keepsNames(fqn, symbol, name);
  return bounds.filter((bound) => (keeps ? bound.as === undefined || bound.as === name : bound.as === name)).length >= count;
}

function augmentsHost(facet: SymbolFacet): boolean {
  return (facet.ir as IRInterface | IRClass).hostAugmentation !== undefined;
}

function describe(bounds: readonly Bound[], index: ProgramIndex): string {
  if (bounds.length === 0) return "nothing";
  const each = bounds.map(({ file, fqn }) => {
    const name = fqn === undefined ? undefined : index.symbols.get(fqn)?.[0]?.facets[0].ir.name;
    return `${name === undefined ? "a helper type" : `another declaration, ${name},`} of ${file === SUPPORT_LIBRARY ? "the support library" : basename(file)}`;
  });
  return bounds.length === 1 ? each[0] : `ambiguous: ${each.join(" and ")}`;
}

/** Per library, each public name with what it binds, by Dart's rules: more than one is an ambiguous export. */
function visibleNames(
  drafts: ReadonlyMap<string, LibraryDraft>,
  exportLines: ReadonlyMap<string, readonly string[]>,
): Map<string, Map<string, Bound[]>> {
  const visible = new Map<string, Map<string, Bound[]>>();
  const directives = new Map<string, { target: string; show?: ReadonlySet<string>; hide: ReadonlySet<string> }[]>();
  const importers = new Map<string, string[]>();
  for (const [file, draft] of drafts) {
    const own = new Map<string, Bound[]>();
    for (const name of draft.publicNames) own.set(name, [{ file }]);
    for (const [fqn, names] of draft.declarations.bySymbol) for (const name of names) own.set(name, [{ file, fqn }]);
    for (const [name, { fqn, name: as }] of draft.aliases) own.set(name, [{ file, fqn, as }]);
    visible.set(file, own);
    const targets = new Map(draft.reExports.map(({ uri, targetFile }) => [uri, targetFile]));
    directives.set(
      file,
      (exportLines.get(file) ?? []).flatMap((line) => {
        const [, uri, show, hide] = EXPORT_LINE.exec(line) ?? [];
        const target = uri === undefined ? undefined : targets.get(uri.replace(/\\(.)/g, "$1"));
        if (target === undefined || !drafts.has(target)) return [];
        importers.set(target, [...(importers.get(target) ?? []), file]);
        return [{ target, ...(show ? { show: new Set(show.split(", ")) } : {}), hide: new Set(hide?.split(", ") ?? []) }];
      }),
    );
  }
  // Stars may form a cycle, so a library whose names grew is told to the ones that export it.
  const queue = new Set(drafts.keys());
  for (const file of queue) {
    queue.delete(file);
    const names = visible.get(file)!;
    let grew = false;
    for (const { target, show, hide } of directives.get(file)!) {
      for (const [name, bounds] of visible.get(target)!) {
        if ((show && !show.has(name)) || hide.has(name)) continue;
        const here = names.get(name) ?? [];
        // A name the library writes itself hides an exported one.
        if (here.some((each) => each.file === file)) continue;
        const added = bounds.filter((bound) => !here.some((each) => each.file === bound.file));
        if (added.length === 0) continue;
        names.set(name, [...here, ...added]);
        grew = true;
      }
    }
    if (grew) for (const importer of importers.get(file) ?? []) queue.add(importer);
  }
  return visible;
}

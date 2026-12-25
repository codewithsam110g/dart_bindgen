import { Symbol, SymbolFacet } from "@/symbol";
import { logicalNameOfFQN, SCOPE_SEPARATOR, sourceFileOfFQN } from "@/symbol/fqn";
import { ambientModuleId, localPathOf } from "@/symbol/exports";
import { IRDeclKind } from "@ir/declaration";
import { IRTypeParam } from "@ir/signature";
import { BackendDiagnostic, LibraryInput } from "../backend";
import { emitFunction, emitVariable, jsSegments } from "./declarations";
import { overloadsOf, publicBase } from "./exportNames";
import { siblingUri } from "./library";
import { ProgramIndex } from "./program";
import { commentLines, dartString } from "./text";
import { EmitContext, emitTypeParams, withTypeParams } from "./types";

/** A Dart `export` directive; `show` is absent for an unfiltered `export *`. */
export interface ReExport {
  uri: string;
  targetFile: string;
  show?: string[];
  /**
   * The Dart names of the declarations to show, in place of `show` until every
   * library is rendered: only the declaring library knows every name it writes
   * for a declaration (`settleReExports`).
   */
  declarations?: string[];
  /**
   * Declarations renamed here: the library declares the public name itself
   * and shows only what the declaring library writes beside the type, the
   * extension and statics no `typedef` carries.
   */
  companions?: string[];
}

/** What a Dart name a library declares for its export lists stands for: a declaration, under another TypeScript name. */
export interface ExportAlias {
  fqn: string;
  name: string;
}

export interface PublicNamePlan {
  /** `export '<library>' [show …]` directives for names and files re-exported. */
  directives: ReExport[];
  /** The names those have, each with what it stands for. */
  aliases: ReadonlyMap<string, ExportAlias>;
  /** Typedefs and second bindings that give a declaration an additional public name. */
  aliasLines: string[];
  /** `export * as ns` pointers: Dart has no namespace re-export (HD-19). */
  comments: string[];
  diagnostics: BackendDiagnostic[];
}

/**
 * What a library must say so its Dart API carries the TypeScript public names
 * of its module (HD-18, HD-19).
 *
 * A name exported as itself is plain `export … show`; a name the module
 * renames cannot be expressed on a Dart `export`, so the library declares it:
 * a `typedef` for a class, interface, enum or type alias (Dart 3 reaches
 * constructors and static members through it), a second `external` binding for
 * a function or variable. Both aim at the declaration itself, wherever it
 * lives, so barrel chains need no intermediate step. `export * as ns` becomes a
 * comment naming the `import … as ns` that gives the same spelling in Dart.
 */
/**
 * The declaration emitters a public name copies from. The `package:js`
 * backend's are the default; another backend passes its own.
 */
export interface PublicNameEmitters {
  emitFunction: typeof emitFunction;
  emitVariable: typeof emitVariable;
  emitTypeParams: typeof emitTypeParams;
}

const PACKAGE_JS_EMITTERS: PublicNameEmitters = { emitFunction, emitVariable, emitTypeParams };

export function planPublicNames(
  input: LibraryInput,
  index: ProgramIndex,
  context: EmitContext,
  emitters: PublicNameEmitters = PACKAGE_JS_EMITTERS,
): PublicNamePlan {
  const directives = new Map<string, ReExport>();
  const aliasLines: string[] = [];
  const comments: string[] = [];
  const diagnostics: BackendDiagnostic[] = [];
  const aliases = new Map<string, ExportAlias>();

  const diagnose = (code: string, name: string, message: string) =>
    diagnostics.push({ code, file: input.sourceFile, name, message });

  const exportFrom = (targetFile: string, names: readonly string[] | undefined, kind: "declarations" | "companions" = "declarations") => {
    if (targetFile === input.sourceFile) return;
    const target = input.outputPathOfFile.get(targetFile);
    if (!target) return;
    const uri = siblingUri(input.outputPath, target);
    const existing = directives.get(uri);
    if (!names) {
      directives.set(uri, { uri, targetFile });
      return;
    }
    // An unfiltered `export *` of the same library already covers the names.
    if (existing && !existing.declarations) return;
    const merged = { declarations: existing?.declarations ?? [], companions: existing?.companions ?? [] };
    merged[kind] = [...new Set([...merged[kind], ...names])];
    if (names.length > 0) directives.set(uri, { uri, targetFile, ...merged });
  };

  const namespaceComment = (written: string, alias: string, targetFile: string) => {
    const target = input.outputPathOfFile.get(targetFile);
    if (!target) return;
    const uri = siblingUri(input.outputPath, target);
    comments.push(...commentLines("//", `${written}: import ${dartString(uri, "'")} as ${alias};`));
    diagnose(
      "NAMESPACE_REEXPORT_NOT_FORWARDED",
      alias,
      `${written} cannot be re-exported by Dart; consumers write import '${uri}' as ${alias}; for the same names`,
    );
  };

  for (const record of input.moduleExports) {
    if (record.kind === "star") {
      if (record.targetFile) exportFrom(record.targetFile, undefined);
      continue;
    }
    if (record.kind === "namespace") {
      if (record.targetFile) {
        namespaceComment(
          `export * as ${exportListName(record.alias)} from '${record.specifier}'`,
          record.alias,
          record.targetFile,
        );
      }
      continue;
    }
    if (record.kind === "assignment") {
      // I-18 / HD-18: a bare `export default X` or `export = X` keeps the
      // declaration's own Dart name. When that declaration lives in another
      // rendered file — an imported name (konva's entry), a global one a
      // `/// <reference path>` reaches (@types/jquery) — the entry library
      // re-exports it under that name; a declaration written here needs
      // nothing. A merged head's namespace members are not re-exported: they
      // are reached through their own library, as everywhere else.
      // A namespace with no declaration of its own is those members alone, and
      // they are re-exported as `export { NS }` re-exports them (D-59).
      const inner = record.expression.split(".").slice(1);
      const named = record.targets.flatMap((fqn) => {
        const symbol = index.symbols.get(fqn)?.[0];
        // Every facet of it: each overload, and the type beside a value of the name.
        const facets = symbol?.facets.filter((each) => each.emit) ?? [];
        if (facets.length === 0) return [];
        const path = localPathOf(facets[0]) ?? logicalNameOfFQN(fqn).split(SCOPE_SEPARATOR);
        // `export = NS.Inner` names what lies under `Inner`.
        const depth = path.length - 1 - inner.length;
        if (inner.some((segment, position) => path[position + 1] !== segment)) return [];
        return [{ fqn, facets, isHead: depth === 0 }];
      });
      const hasHead = named.some((each) => each.isHead);
      for (const { fqn, facets, isHead } of named) {
        if (hasHead && !isHead) continue;
        exportFrom(sourceFileOfFQN(fqn), facets.map((each) => index.dartNameOf(each)));
      }
      continue;
    }
    if (record.kind !== "named") continue;

    for (const element of record.resolvedElements ?? []) {
      if (element.namespaceFile) {
        namespaceComment(`export { ${exportListName(element.name)} }`, element.name, element.namespaceFile);
        continue;
      }
      let namespaceRename = false;
      for (const fqn of element.fqns) {
        const symbol = index.symbols.get(fqn)?.[0];
        if (!symbol) continue;
        const facets = symbol.facets.filter((facet) => facet.emit);
        if (facets.length === 0) continue;
        const declaredIn = sourceFileOfFQN(fqn);
        const path = localPathOf(facets[0]);

        // A namespace has no Dart declaration to rename: its members are
        // top-level names already, and they keep them.
        if (path && path.length > 1) {
          if (element.name !== path[0] && element.name !== "default") namespaceRename = true;
          exportFrom(
            declaredIn,
            facets.map((facet) => index.dartNameOf(facet)),
          );
          continue;
        }

        const overloaded = overloadsOf(symbol).length > 1;
        for (const facet of facets) {
          const own = index.dartNameOf(facet);
          // A bare `default` keeps the declaration's own name.
          if (element.name === "default") {
            exportFrom(declaredIn, [own]);
            continue;
          }
          const isMadeUp = overloaded && facet.ir.kind === IRDeclKind.Function;
          // Under its own name an overload keeps the name its library wrote,
          // whatever it is (D-65). Anything else TypeScript named, so where a
          // clash renamed it there (`Point_2`), the list gives it that name.
          if (isMadeUp ? index.exports.keepsNames(fqn, symbol, element.name) : own === publicBase(symbol, facet, element.name)) {
            exportFrom(declaredIn, [own]);
            continue;
          }
          const unavailable = (name: string) => aliases.has(name) || context.plan.isDeclared(name);
          const expected = isMadeUp
            ? index.exports.aliasNames(fqn, element.name)!.get(facet)!
            : publicBase(symbol, facet, element.name);
          if (context.notes) context.notes.length = 0;
          const lines = aliasFor(input, index, context, emitters, {
            fqn,
            symbol,
            facet,
            declaredIn,
            // The module whose export list names it: the file's, or an ambient module's.
            entry: record.module !== undefined ? ambientModuleId(record.module) : input.sourceFile,
            written: describeElement(element.from, element.name, record.specifier),
            publicName: element.name,
            aliasName: expected,
          });
          if (!lines) continue;
          if (unavailable(expected)) {
            diagnose(
              "PUBLIC_NAME_UNAVAILABLE",
              element.name,
              `public name ${element.name} cannot be declared: ${expected} is already a top-level name of this library`,
            );
            continue;
          }
          aliases.set(expected, { fqn, name: element.name });
          aliasLines.push(...lines, "");
          if (facet.ir.kind === IRDeclKind.Class || facet.ir.kind === IRDeclKind.Interface || facet.ir.kind === IRDeclKind.Enum) {
            exportFrom(declaredIn, [own], "companions");
          }
          // What lowering a type found, which no diagnostic of the declaring library says about this one (RC2-016).
          for (const [message, code] of new Map((context.notes ?? []).map((note) => [note.message, note.code]))) {
            diagnose(code, element.name, `${element.name}: ${message}`);
          }
        }
      }
      if (namespaceRename) {
        diagnose(
          "PUBLIC_NAME_UNAVAILABLE",
          element.name,
          `namespace ${element.from} exported as ${element.name} cannot be renamed in Dart; its members keep their own names`,
        );
      }
    }
  }

  return {
    directives: [...directives.values()].sort((a, b) => a.uri.localeCompare(b.uri)),
    aliases,
    aliasLines,
    comments,
    diagnostics,
  };
}

/**
 * A name as an export list spells it: bare when it is an identifier, quoted
 * otherwise (`export { x as "a-b" }`). The records carry the decoded name.
 */
function exportListName(name: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
}

function describeElement(from: string, name: string, specifier: string | undefined): string {
  const written = from === name ? exportListName(name) : `${exportListName(from)} as ${exportListName(name)}`;
  return `export { ${written} }${specifier === undefined ? "" : ` from '${specifier}'`}`;
}

interface AliasTarget {
  fqn: string;
  symbol: Symbol;
  facet: SymbolFacet;
  declaredIn: string;
  /** The export graph module whose export list gives the public name. */
  entry: string;
  /** The export statement, for the doc comment. */
  written: string;
  /** The TypeScript public name. */
  publicName: string;
  /** The Dart name that carries it. */
  aliasName: string;
}

/** The declaration of one additional public name, or undefined if Dart has none to give. */
function aliasFor(
  input: LibraryInput,
  index: ProgramIndex,
  context: EmitContext,
  emitters: PublicNameEmitters,
  target: AliasTarget,
): string[] | undefined {
  const { facet, fqn, aliasName } = target;
  const doc = commentLines(
    "///",
    `Public name \`${exportListName(target.publicName)}\` of \`${facet.ir.name}\` (\`${target.written}\`).`,
  );
  const kind = facet.ir.kind;

  if (kind === IRDeclKind.Function || kind === IRDeclKind.Variable) {
    const renamed = { ...facet, ir: { ...facet.ir, dartName: aliasName } } as SymbolFacet;
    const own = context.routes?.routedAs(fqn, target.entry, target.publicName);
    let segments: readonly string[] | undefined = own;
    if (!segments && context.routes && !context.routes.hasRuntimeRoute(fqn)) {
      // I-17: no input exports this declaration, so no route says where the
      // runtime puts it. Bind the name this export list gives it rather than
      // the local one: a default-export pattern's local name (`_default`, how
      // chart.js's compiled files spell it) is a compiler artifact no runtime
      // exposes, while the public name is what the module's consumers call.
      const base = jsSegments(facet, { ...context, currentFQN: fqn, routes: undefined, segmentsOverride: undefined });
      segments = [...base.slice(0, -1), target.publicName];
    }
    const scoped: EmitContext = {
      ...context,
      currentFQN: fqn,
      segmentsOverride: segments ?? jsSegments(facet, { ...context, currentFQN: fqn }),
    };
    const emitted =
      kind === IRDeclKind.Function ? emitters.emitFunction(renamed, scoped) : emitters.emitVariable(renamed, scoped);
    return [...doc, ...emitted.lines.filter((line) => !line.startsWith("///"))];
  }

  // Types: class, interface, enum, type alias. Another name for the Dart type.
  const typeFacet = index.typeFacet(fqn);
  if (!typeFacet || typeFacet !== facet) return undefined;
  const typeParams = (facet.ir as { typeParams?: readonly IRTypeParam[] }).typeParams ?? [];
  const own = index.dartNameOf(facet);
  const source =
    target.declaredIn === input.sourceFile
      ? own
      : context.plan.siblingName(input.outputPathOfFile.get(target.declaredIn)!, own);
  const inner = withTypeParams(context, typeParams);
  const parameters = emitters.emitTypeParams(typeParams, inner);
  const args =
    typeParams.length > 0 ? `<${typeParams.map((parameter) => parameter.dartName ?? parameter.name).join(", ")}>` : "";
  return [...doc, `typedef ${aliasName}${parameters} = ${source}${args};`];
}

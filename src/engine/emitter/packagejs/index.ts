import { basename, extname } from "../../../paths";
import { Symbol, SymbolFacet } from "@/symbol";
import { sourceFileOfFQN } from "@/symbol/fqn";
import { isDeclarationFileName, stripDeclarationSuffix } from "@/resolution/declarationFile";
import { IRDeclKind } from "@ir/declaration";
import { DART_RESERVED_WORDS } from "@engine/semantic/keywords";
import {
  Backend,
  BackendDiagnostic,
  LibraryInput,
  RenderedLibrary,
  RenderSession,
  SUPPORT_LIBRARY,
} from "../backend";
import { renderSupportLibrary, SUPPORT_PUBLIC_NAMES, supportExports } from "./support";
import {
  emitAnonymousDefault,
  emitAugmentation,
  emitClass,
  emitEnum,
  emitFunction,
  emitInterface,
  EmittedDeclaration,
  emitTypeAlias,
  emitVariable,
} from "./declarations";
import { declaredMemberNames, isJsPropertyPath, jsPath, NOMINAL } from "./declarations";
import { LibraryPlan, siblingUri } from "./library";
import { EXPORTS_MARKER, IMPORT_CLOSE, IMPORT_OPEN, IMPORT_SEP, SUPPORT_CLOSE, SUPPORT_OPEN } from "./markers";
import { ProgramIndex, sdkAugmentation, unhideTopLevelNames } from "./program";
import { ExplicitReExport, planPublicNames, ReExport } from "./publicNames";
import { needsRuntimePath, planRoutes, RoutePlan, umdRootOf } from "./routes";
import { commentLines, dartString } from "./text";
import { EmitContext } from "./types";

const TYPE_DEFINITIONS_HEADER = [
  "// " + "-".repeat(75),
  "// Type definitions",
  "//",
  "// TypeScript constructs with no direct Dart representation. Each one is",
  "// stated once, with its original spelling, and every use site refers to it",
  "// by name. Replacing a `dynamic` here upgrades every use site at once.",
  "// " + "-".repeat(75),
];

/**
 * The v1 backend: `package:js` bindings compatible with the archived
 * `js_facade_gen` (see `def_files/js_facade_gen_test_cases.md`), with named
 * degradations instead of inline `dynamic` comments.
 */
export interface PackageJsOptions {
  /**
   * Global object that module libraries without `export as namespace` are
   * reached through, e.g. `THREE` for three.js's classic build. Their
   * declarations then bind `THREE.<name>` instead of bare globals.
   */
  jsRoot?: string;
  /**
   * The root's value is the module's default export itself (I-16): `export
   * default X` binds the root, not `<root>.default`. Without it the default
   * binds `<root>.default` as it always has.
   */
  rootIsDefault?: boolean;
}

export function createPackageJsBackend(options: PackageJsOptions = {}): Backend {
  return {
    id: "package:js",
    renderLibraries(
      inputs: readonly LibraryInput[],
      session?: RenderSession,
    ): Map<string, RenderedLibrary> {
      if (inputs.length === 0) return new Map();
      // js_facade_gen's spelling of a name Dart would make private (HD-30).
      const names = unhideTopLevelNames(inputs[0].program.symbols, (hidden) => `JS$${hidden}`);
      const index = new ProgramIndex(inputs[0].program.symbols, inputs[0].outputPathOfFile, {
        names,
        unhidden: new Set(names.keys()),
      });
      // Paths depend on other files' export lists, so they are planned once per
      // render over the whole program (HD-17).
      const routes = planRoutes(inputs[0].program, options.jsRoot, options.rootIsDefault);
      const drafts = new Map<string, LibraryDraft>();
      for (const input of inputs) {
        const cached = session?.cache.get(input.sourceFile) as LibraryDraft | undefined;
        // A library re-renders when its own file changed, when what the export
        // graph says about it changed (its declarations' paths, what its export
        // lists resolve to), or when it declares additional public names, which
        // copy signatures from other files.
        const reusable =
          cached !== undefined &&
          !session!.dirty.has(input.sourceFile) &&
          !cached.volatile &&
          cached.routeKey === exportKeyOf(input, index, routes);
        const draft = reusable ? cached : renderLibrary(input, index, options, routes);
        session?.cache.set(input.sourceFile, draft);
        drafts.set(input.sourceFile, draft);
      }
      if (session) {
        const live = new Set(inputs.map((input) => input.sourceFile));
        for (const file of [...session.cache.keys()]) if (!live.has(file)) session.cache.delete(file);
      }
      // The shared support library exists only if some library used it.
      const usesSupport = [...drafts.values()].some((draft) =>
        draft.reExports.some((directive) => directive.targetFile === SUPPORT_LIBRARY),
      );
      if (usesSupport) {
        drafts.set(SUPPORT_LIBRARY, {
          content: `${renderSupportLibrary().replace(/\n$/, "")}\n`,
          diagnostics: [],
          publicNames: new Set(SUPPORT_PUBLIC_NAMES),
          declarations: noDeclarations(),
          reExports: [],
          explicit: [],
          comments: [],
          volatile: false,
          routeKey: "",
        });
      }
      const settled = settleReExports(drafts);
      const hidden = resolveExports(settled.drafts, settled.explicit);
      const result = new Map<string, RenderedLibrary>();
      for (const [file, draft] of settled.drafts) {
        const exportLines = [
          ...draft.reExports
            .map((directive) => formatExport(directive, hidden.get(file)?.get(directive.uri) ?? []))
            .filter((line): line is string => line !== undefined),
          ...draft.comments,
        ];
        result.set(file, {
          // A function replacer: a string one reads `$&` and `$'` in the lines, and
          // a name or a file may spell them.
          content: draft.content.replace(EXPORTS_MARKER, () =>
            exportLines.length > 0 ? `\n${exportLines.join("\n")}` : "",
          ),
          diagnostics: draft.diagnostics,
        });
      }
      return result;
    },
  };
}

export interface LibraryDraft extends RenderedLibrary {
  publicNames: Set<string>;
  /**
   * Every public top-level name the library writes for each of its
   * declarations, by the declaration's Dart name: the class with its extension
   * and the statics bound beside it, nothing for a declaration that writes none.
   */
  declarations: DeclaredNames;
  reExports: ReExport[];
  /** What the module's own export lists re-export by name (I-17). */
  explicit: ExplicitReExport[];
  /** Lines after the `export` directives (`export * as ns` pointers, HD-19). */
  comments: string[];
  /** States public names, which depend on other files: never served from the cache. */
  volatile: boolean;
  /** What the route plan said about this library when it was rendered. */
  routeKey: string;
}

export interface DeclaredNames {
  /** By the Dart name of one declaration (one overload, or the type beside a value). */
  byName: Map<string, Set<string>>;
  /** By FQN: everything written for one TypeScript name, all overloads and both halves of a pair. */
  bySymbol: Map<string, Set<string>>;
}

export function noDeclarations(): DeclaredNames {
  return { byName: new Map(), bySymbol: new Map() };
}

/** Emits one declaration and records the names its lines write (`LibraryDraft.declarations`). */
export function recordDeclaration(
  declarations: DeclaredNames,
  plan: LibraryPlan,
  fqn: string,
  name: string,
  emit: () => EmittedDeclaration,
): EmittedDeclaration {
  // A declaration with a body is announced by the emitter, not read off its lines (`declarePublic`).
  const announced = new Set(plan.publicDeclarations());
  const emitted = emit();
  if (emitted.lines.length === 0) return emitted;
  const names = declarations.byName.get(name) ?? new Set<string>();
  declarations.byName.set(name, names);
  const all = declarations.bySymbol.get(fqn) ?? new Set<string>();
  declarations.bySymbol.set(fqn, all);
  const add = (each: string) => {
    if (each.startsWith("_")) return;
    names.add(each);
    all.add(each);
  };
  for (const line of emitted.lines) declareTopLevel({ declare: add }, line);
  for (const each of plan.publicDeclarations()) if (!announced.has(each)) add(each);
  return emitted;
}

/**
 * Spells every re-export with the names the declaring libraries write, now
 * that all of them are rendered. The drafts may be a watch session's cached
 * ones, so they are copied, not changed.
 */
export function settleReExports(drafts: ReadonlyMap<string, LibraryDraft>): {
  drafts: Map<string, LibraryDraft>;
  explicit: Map<string, Map<string, string>>;
} {
  const namesOf = (file: string, name: string) => [...(drafts.get(file)?.declarations.byName.get(name) ?? [])];
  const settled = new Map<string, LibraryDraft>();
  const explicit = new Map<string, Map<string, string>>();
  for (const [file, draft] of drafts) {
    settled.set(file, {
      ...draft,
      reExports: draft.reExports.flatMap(({ declarations, companions, ...directive }) => {
        if (!declarations) return [directive];
        const show = new Set(declarations.flatMap((name) => namesOf(directive.targetFile, name)));
        for (const name of companions ?? []) {
          for (const each of namesOf(directive.targetFile, name)) if (each !== name) show.add(each);
        }
        return show.size > 0 ? [{ ...directive, show: [...show].sort() }] : [];
      }),
    });
    const origins = new Map<string, string>();
    const contested = new Set<string>();
    for (const entry of draft.explicit) {
      for (const name of namesOf(entry.file, entry.name)) {
        // One Dart name for two declarations (TypeScript's type of one file and value of another) keeps the star rules.
        if ((origins.get(name) ?? entry.file) !== entry.file) contested.add(name);
        origins.set(name, entry.file);
      }
    }
    for (const name of contested) origins.delete(name);
    if (origins.size > 0) explicit.set(file, origins);
  }
  return { drafts: settled, explicit };
}

export function formatExport(directive: ReExport, hide: readonly string[]): string | undefined {
  if (directive.show) {
    const shown = directive.show.filter((name) => !hide.includes(name));
    return shown.length > 0 ? `export ${dartString(directive.uri, "'")} show ${shown.join(", ")};` : undefined;
  }
  return hide.length > 0
    ? `export ${dartString(directive.uri, "'")} hide ${[...hide].sort().join(", ")};`
    : `export ${dartString(directive.uri, "'")};`;
}

/**
 * Computes `hide` lists so no library exports one name from two different
 * declarations — a Dart error (`AMBIGUOUS_EXPORT`). This matches TypeScript,
 * where a name supplied by two `export *` sources is simply not exported —
 * and a name the library's own export list re-exports explicitly is exported
 * from the declaration that list names, over any star (I-17): `explicit` holds,
 * per library, each such Dart name and the file that declares it.
 */
export function resolveExports(
  drafts: ReadonlyMap<string, LibraryDraft>,
  explicit: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map(),
): Map<string, Map<string, string[]>> {
  const hidden = new Map<string, Map<string, string[]>>();
  const memo = new Map<string, Map<string, Set<string>>>();
  const active = new Set<string>();

  const exportsOf = (file: string): Map<string, Set<string>> => {
    const cached = memo.get(file);
    if (cached) return cached;
    const draft = drafts.get(file);
    const own = new Map<string, Set<string>>();
    for (const name of draft?.publicNames ?? []) own.set(name, new Set([file]));
    if (!draft || active.has(file)) return own;
    active.add(file);

    const declared = new Map(explicit.get(file) ?? []);
    // The file a name's explicit re-export denotes, when the library does not
    // declare the name itself (a declaration of its own keeps the rules below).
    const explicitOrigin = (name: string): string | undefined =>
      own.has(name) ? undefined : declared.get(name);

    const provided = draft.reExports.map((directive) => {
      const names = new Map<string, Set<string>>();
      for (const [name, origins] of exportsOf(directive.targetFile)) {
        if (directive.show && !directive.show.includes(name)) continue;
        names.set(name, origins);
      }
      return names;
    });
    // The name is TypeScript's, and one of its Dart names stands for all: where
    // the list's declaration displaces a star's, the names only the star's has
    // (a third overload) go with it.
    for (const names of provided) {
      for (const [name, from] of [...names]) {
        const origin = explicitOrigin(name);
        if (origin === undefined || from.size !== 1 || from.has(origin)) continue;
        for (const written of drafts.get([...from][0])?.declarations.bySymbol.values() ?? []) {
          if (written.has(name)) for (const each of written) if (!declared.has(each)) declared.set(each, origin);
        }
      }
    }
    const origins = new Map<string, Set<string>>();
    const sources = new Map<string, number>();
    for (const [name, from] of own) origins.set(name, new Set(from));
    // An explicit re-export wins over a star's contribution (I-17): the name
    // denotes the declaration the export list names, so a star supplying
    // another declaration cannot make it ambiguous, and only a directive
    // reaching that declaration keeps it.
    const kept = new Map<string, Set<string>>();
    for (const names of provided) {
      for (const [name, from] of names) {
        const origin = explicitOrigin(name);
        if (origin !== undefined) {
          if (from.size === 1 && from.has(origin)) {
            const set = kept.get(name) ?? new Set<string>();
            set.add(origin);
            kept.set(name, set);
          }
          continue;
        }
        const set = origins.get(name) ?? new Set<string>();
        from.forEach((each) => set.add(each));
        origins.set(name, set);
        sources.set(name, (sources.get(name) ?? 0) + 1);
      }
    }
    const ambiguous = new Set(
      [...origins].filter(([name, from]) => from.size > 1 || (own.has(name) && sources.has(name))).map(([name]) => name),
    );
    const hides = new Map<string, string[]>();
    draft.reExports.forEach((directive, i) => {
      const hide = [...provided[i].keys()].filter((name) => {
        const origin = explicitOrigin(name);
        if (origin !== undefined) {
          const from = provided[i].get(name)!;
          return !(from.size === 1 && from.has(origin));
        }
        return ambiguous.has(name);
      });
      if (hide.length > 0) hides.set(directive.uri, hide);
    });
    if (hides.size > 0) hidden.set(file, hides);

    const result = new Map(own);
    for (const [name, from] of kept) result.set(name, from);
    for (const names of provided) {
      for (const [name, from] of names) {
        if (ambiguous.has(name)) continue;
        // An explicit name is exported only through the directives above.
        if (explicitOrigin(name) !== undefined) continue;
        result.set(name, from);
      }
    }
    active.delete(file);
    memo.set(file, result);
    return result;
  };

  for (const file of [...drafts.keys()].sort()) exportsOf(file);
  return hidden;
}

function renderLibrary(
  input: LibraryInput,
  index: ProgramIndex,
  options: PackageJsOptions,
  routes: RoutePlan,
): LibraryDraft {
  const plan = new LibraryPlan(input.outputPath, undefined, undefined, "declared");
  const root = umdRootOf(input.program, input.sourceFile) ?? options.jsRoot;
  const context: EmitContext = {
    plan,
    index,
    file: input.sourceFile,
    scope: new Map(),
    outputPath: input.outputPath,
    routes,
    nominal: NOMINAL,
    notes: [],
    ...(root ? { jsRoot: root } : {}),
    ...(input.supportPath ? { shared: { path: input.supportPath, used: new Set<string>() } } : {}),
  };
  const diagnostics: BackendDiagnostic[] = [...routes.conflictsOf(input.sourceFile)];

  const facets = (symbols: readonly Symbol[]) =>
    symbols.flatMap((symbol) =>
      symbol.facets.filter((facet) => facet.emit).map((facet) => ({ symbol, facet })),
    );
  const declared = facets(input.symbols.filter((symbol) => !symbol.minted)).sort(
    (a, b) => a.facet.origin.sourceOrder - b.facet.origin.sourceOrder,
  );
  const minted = facets(input.symbols.filter((symbol) => symbol.minted)).sort((a, b) =>
    a.symbol.fqn.localeCompare(b.symbol.fqn),
  );

  const body: string[] = [];
  const declarations = noDeclarations();
  // Declarations no input exports, named in one diagnostic per library (HD-21):
  // a library such as three's `nodes/` can leave hundreds, and one line each
  // tells the user nothing the list does not.
  const unrouted = new Map<string, string>();
  const emitOne = ({ symbol, facet }: { symbol: Symbol; facet: SymbolFacet }) => {
    let emitted: EmittedDeclaration;
    if (routes.isMissing(symbol.fqn) && !unrouted.has(symbol.fqn)) {
      const bound = jsPath(facet, { ...context, currentFQN: symbol.fqn });
      unrouted.set(symbol.fqn, `${facet.ir.name} (${bound})`);
    }
    context.notes!.length = 0;
    try {
      const own = index.dartNameOf(index.aliasOwnerOf(symbol.fqn) ?? facet);
      emitted = recordDeclaration(declarations, plan, symbol.fqn, own, () => emitFacet(facet, context, symbol.fqn));
      // What lowering a type found, and no line of the declaration says (D-09): once each.
      for (const message of new Set(context.notes!.map((note) => `${note.code}\u0000${note.message}`))) {
        const [code, text] = message.split("\u0000");
        emitted.diagnostics.push({ code: code as "BOUND_WIDENED", name: facet.ir.name, message: `${facet.ir.name}: ${text}` });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      emitted = {
        lines: commentLines("//", `ERROR emitting ${symbol.fqn}: ${message}`),
        diagnostics: [],
      };
      diagnostics.push({
        code: "EMIT_ERROR",
        file: input.sourceFile,
        name: symbol.fqn,
        message,
      });
    }
    plan.noteDeclaration(emitted.lines, declaredMemberNames(facet.ir, index));
    for (const line of emitted.lines) declareTopLevel(plan, line);
    if (emitted.lines.length > 0) body.push(...emitted.lines, "");
    for (const diagnostic of emitted.diagnostics) {
      diagnostics.push({ ...diagnostic, file: input.sourceFile });
    }
  };

  declared.forEach(emitOne);

  if (unrouted.size > 0) {
    const count = unrouted.size;
    diagnostics.push({
      code: "EXPORT_ROUTE_MISSING",
      file: input.sourceFile,
      name: input.sourceFile,
      message: `${count} declaration${count === 1 ? " is" : "s are"} not exported by any input file; ${count === 1 ? "it binds" : "each binds"} its own name: ${[...unrouted.values()].join(", ")}`,
    });
  }

  // Ambient modules whose specifier cannot be an `@JS` path bind bare globals
  // when nothing supplies a root (HD-20): said once per module.
  const unrooted = new Map<string, Set<string>>();
  if (!context.jsRoot) {
    for (const { symbol, facet } of declared) {
      const scope = facet.origin.scopes[0];
      if (scope?.kind !== "externalModule" || isJsPropertyPath(scope.specifier)) continue;
      if (!needsRuntimePath(symbol)) continue;
      const names = unrooted.get(scope.specifier) ?? new Set<string>();
      names.add(symbol.fqn);
      unrooted.set(scope.specifier, names);
    }
  }
  for (const [specifier, names] of [...unrooted].sort(([a], [b]) => a.localeCompare(b))) {
    diagnostics.push({
      code: "AMBIENT_MODULE_UNROOTED",
      file: input.sourceFile,
      name: specifier,
      message: `ambient module "${specifier}" has no JavaScript global to bind under: its ${names.size} value(s) bind bare globals; pass --js-root <global> to bind them under one`,
    });
  }

  // The public names of this library's module that are not its declarations'
  // own names (HD-18), and the namespace re-exports Dart cannot forward (HD-19).
  const names = planPublicNames(input, index, context);
  for (const line of names.aliasLines) declareTopLevel(plan, line);
  body.push(...names.aliasLines);
  diagnostics.push(...names.diagnostics);

  if (minted.length > 0) {
    body.push(...TYPE_DEFINITIONS_HEADER, "");
    minted.forEach(emitOne);
  }

  const directives = names.directives;
  // A library that uses shared support names re-exports them, so users get
  // `Promise` and its `toFuture` extension from the library they import.
  if (context.shared && context.shared.used.size > 0) {
    directives.push({
      uri: siblingUri(input.outputPath, context.shared.path),
      targetFile: SUPPORT_LIBRARY,
      show: [...new Set([...context.shared.used].flatMap(supportExports))].sort(),
    });
    directives.sort((a, b) => a.uri.localeCompare(b.uri));
  }
  const finished = plan.finish(
    body.join("\n").replace(/\n+$/, ""),
    minted.length > 0 ? [] : TYPE_DEFINITIONS_HEADER,
  );

  const header = [
    ...commentLines("//", `Generated by dart_bindgen from ${basename(input.sourceFile)}`),
    "// Do not edit directly",
    "",
    "@JS()",
    `library ${libraryName(input.sourceFile)};`,
    "",
    "import 'package:js/js.dart';",
    ...finished.imports,
    EXPORTS_MARKER,
    "",
  ];
  const content = `${[...header, finished.body].join("\n").replace(/\n+$/, "")}\n`
    .replace(`${EXPORTS_MARKER}\n`, () => EXPORTS_MARKER);
  const publicNames = new Set<string>();
  for (const line of finished.body.split("\n")) {
    declareTopLevel({ declare: (name) => publicNames.add(name) }, line);
  }
  for (const name of plan.publicDeclarations()) publicNames.add(name);
  for (const name of [...publicNames]) if (name.startsWith("_")) publicNames.delete(name);
  return {
    content,
    diagnostics,
    publicNames,
    declarations,
    reExports: directives,
    explicit: names.explicit,
    comments: names.comments,
    // An additional public name copies a signature from the declaration's own
    // file, so such a library is never served from the cache.
    volatile: names.aliasLines.length > 0,
    routeKey: exportKeyOf(input, index, routes),
  };
}

/**
 * Everything the export graph contributes to one library besides its own text:
 * its declarations' runtime paths, what its export lists resolve to, and the
 * Dart names those resolve to (the `show` lists spell them).
 */
function exportKeyOf(input: LibraryInput, index: ProgramIndex, routes: RoutePlan): string {
  // Where shared support lives is part of what a library says: one library
  // declares it inline, several import it (E-40), so a library rendered under
  // the other placement is never reused (DAR-017).
  const key = JSON.stringify([routes.keyOf(input.sourceFile), input.supportPath ?? null]);
  if (input.moduleExports.length === 0) return key;
  const targets = input.moduleExports.flatMap((record) =>
    record.kind === "named"
      ? (record.resolvedElements ?? []).flatMap((element) => element.fqns)
      : record.kind === "assignment"
        ? record.targets
        : [],
  );
  const dartNames = targets.map((fqn) =>
    (index.symbols.get(fqn) ?? []).flatMap((symbol) =>
      symbol.facets.filter((facet) => facet.emit).map((facet) => index.dartNameOf(facet)),
    ),
  );
  return JSON.stringify([key, input.moduleExports, dartNames]);
}

function emitFacet(
  facet: SymbolFacet,
  context: EmitContext,
  fqn: string,
): EmittedDeclaration {
  if (facet.ir.modifiers.isAnonymousDefault) return emitAnonymousDefault(facet);
  // §5.11: an alias that solely owns an object literal is emitted as the class.
  if (context.index.isOwningAlias(facet)) return { lines: [], diagnostics: [] };
  const owner = context.index.aliasOwnerOf(fqn);
  const resolvedName = context.index.dartNameOf(owner ?? facet);
  if (owner || resolvedName !== (facet.ir.dartName ?? facet.ir.name)) {
    facet = {
      ...facet,
      ir: {
        ...facet.ir,
        dartName: resolvedName,
        ...(owner?.ir.jsDoc ? { jsDoc: owner.ir.jsDoc } : {}),
      },
    };
  }
  // The declaration's FQN decides its runtime path, so every kind carries it.
  const scoped = { ...context, currentFQN: fqn };
  switch (facet.ir.kind) {
    case IRDeclKind.Class:
      return sdkAugmentation(facet) ? emitAugmentation(facet, scoped) : emitClass(facet, scoped);
    case IRDeclKind.Interface:
      return sdkAugmentation(facet) ? emitAugmentation(facet, scoped) : emitInterface(facet, scoped);
    case IRDeclKind.Function:
      return emitFunction(facet, scoped);
    case IRDeclKind.Variable:
      return emitVariable(facet, scoped);
    case IRDeclKind.TypeAlias:
      return emitTypeAlias(facet, scoped);
    case IRDeclKind.Enum:
      return emitEnum(facet, scoped);
  }
}

/**
 * Records the top-level names an emitted declaration introduces. Reads the line
 * as text, so a block comment is blanked first: the ones the backend writes
 * hold type source text (`T /* extends "<(" *\/`), and brackets in it would
 * otherwise move the parameter list this scan looks for. `blockComment` never
 * lets one hold a closer or an opener, so `/* … *\/` is exactly one comment.
 */
const IMPORT_TOKEN_RE = new RegExp(`${IMPORT_OPEN}\\d+${IMPORT_SEP}([^${IMPORT_CLOSE}]+)${IMPORT_CLOSE}`, "g");
const SUPPORT_TOKEN_RE = new RegExp(`${SUPPORT_OPEN}\\d+${SUPPORT_CLOSE}`, "g");

export function declareTopLevel(plan: Pick<LibraryPlan, "declare">, emitted: string): void {
  const line = emitted
    .replace(/\/\*.*?\*\//g, " ")
    .replace(IMPORT_TOKEN_RE, "$1")
    .replace(SUPPORT_TOKEN_RE, "T");
  const patterns = [
    /^(?:abstract\s+)?(?:final\s+)?class ([A-Za-z_$][\w$]*)/,
    // The dart:js_interop backend's declarations (the package:js backend writes none).
    /^extension type ([A-Za-z_$][\w$]*)/,
    /^typedef ([A-Za-z_$][\w$]*)/,
    /^extension ([A-Za-z_$][\w$]*)/,
    /^external .*\bget ([A-Za-z_$][\w$]*);$/,
    /^external set ([A-Za-z_$][\w$]*)\(/,
    // A getter or setter with a body, written at column 0 (HD-26, HD-27): `T get n =>`, `T get n {`, `set n(T v) =>`.
    /^(?!abstract\b)[A-Za-z_$][^()]*\sget ([A-Za-z_$][\w$]*)\s*(?:=>|\{)/,
    /^set ([A-Za-z_$][\w$]*)\(.*\)\s*(?:=>|\{)/,
  ];
  for (const pattern of patterns) {
    const match = line.match(pattern);
    if (match) {
      plan.declare(match[1]);
      return;
    }
  }
  // `external <type> name<T>(...)`, or a function with a body (HD-26, HD-27) at column 0
  // (`T name<U>(…) =>`, `T name(…) {`): the identifier before the parameter list at bracket depth zero.
  const external = line.startsWith("external ");
  if (external || (/^[A-Za-z_$]/.test(line) && /=>|\{\s*$/.test(line))) {
    let depth = 0;
    for (let i = external ? "external ".length : 0; i < line.length; i++) {
      const char = line[i];
      if (char === "<") depth++;
      else if (char === ">") depth--;
      else if (char === "(" && depth === 0) {
        const head = line.slice(0, i).replace(/<[^<>]*(?:<[^<>]*>[^<>]*)*>$/, "");
        const match = head.match(/([A-Za-z_$][\w$]*)$/);
        if (match?.[1] === "Function") {
          // The parameters of a function type the declaration returns: its name comes after them.
          let open = 1;
          while (open > 0 && ++i < line.length) open += line[i] === "(" ? 1 : line[i] === ")" ? -1 : 0;
          continue;
        }
        if (match) plan.declare(match[1]);
        return;
      }
    }
  }
}

/** A keyword-safe library identifier (`E-33`). */
export function libraryName(sourceFile: string): string {
  let fileName = basename(sourceFile);
  if (isDeclarationFileName(fileName)) fileName = stripDeclarationSuffix(fileName);
  else if (fileName.endsWith(".ts")) fileName = fileName.slice(0, -3);
  else fileName = fileName.replace(extname(fileName), "");
  const sanitized = fileName.replace(/[^a-zA-Z0-9]/g, "_");
  if (/^[a-zA-Z_]/.test(sanitized) && !DART_RESERVED_WORDS.has(sanitized)) {
    return sanitized;
  }
  return `dart_bindgen_${sanitized || "bindings"}`;
}

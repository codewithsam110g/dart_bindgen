import { ts } from "ts-morph";
import { describe, expect, test } from "vitest";
import { createMemoryFileSystem, generate } from "../../src/api/index";
import { OutputTarget } from "../../src/engine/emitter/targets";

/**
 * What every generated library exports, against the TypeScript checker, over
 * random modules (D-65): overloads, literal overloads, functions and classes
 * whose names are also the ones overloads get in Dart, under aliases, lists
 * and stars, unexported ones and stars that form a cycle among them. The
 * programs come from fixed seeds. Each signature has a parameter, and each
 * class a member, of its own name, which says what a Dart name binds.
 */

const TARGETS: OutputTarget[] = ["js_interop", "package:js"];
const PROGRAMS = 1500;
const OVERLOADED = ["f", "g", "_h"];
const SINGLE = ["f_1", "g_1", "g_2", "g_click", "g_1_2", "f_click", "f_2", "f_hover", "g", "f$private"];
/** Kinds with one name in Dart: `f$private` is what a private one is called (D-67). */
const KINDS = ["single", "single", "class", "type", "interface", "enum"];
const FILES = ["a", "b", "c", "index"];

type Sources = Record<string, string>;

function program(seed: number): Sources {
  let state = seed * 7919 + 17;
  const random = () => (state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const chance = (p: number) => random() < p;
  for (let i = 0; i < 5; i++) random();
  const files: Sources = {};
  const exported: Record<string, Set<string>> = {};
  FILES.forEach((file, position) => {
    const lines: string[] = [];
    const listed = new Set<string>();
    const list = (name: string, line: string) => {
      if (!listed.has(name)) lines.push(line);
      listed.add(name);
    };
    const declare = (name: string, kind: string) => {
      const mark = `p_${file}_${name.replace(/^_/, "u")}`;
      const byList = chance(0.35) || listed.has(name);
      const prefix = byList ? "" : "export ";
      if (!byList) listed.add(name);
      if (kind === "class") lines.push(`${prefix}declare class ${name} { ${mark}_0: number }`);
      else if (kind === "type") lines.push(`${prefix}type ${name} = { ${mark}_0: number };`);
      else if (kind === "interface") lines.push(`${prefix}interface ${name} { ${mark}_0: number }`);
      else if (kind === "enum") lines.push(`${prefix}declare enum ${name} { ${mark}_0 = 1 }`);
      else {
        const types = kind === "single" ? ["number"] : kind === "literal" ? ['"click"', '"hover"'] : ["number", "string"];
        types.forEach((type, i) => lines.push(`${prefix}declare function ${name}(${mark}_${i}: ${type}): void;`));
      }
      // Under its own name, another one, or none when the name is listed already or by chance.
      if (byList && !chance(0.3)) {
        const as = chance(0.5) ? pick([...OVERLOADED, ...SINGLE]) : name;
        list(as, `export { ${name} as ${as} };`);
      }
    };
    const kinds = new Map<string, string>();
    for (const name of OVERLOADED) if (chance(0.45)) kinds.set(name, pick(["literal", "number", "number", ...KINDS]));
    for (const name of SINGLE) if (chance(0.12) && !kinds.has(name)) kinds.set(name, pick(KINDS));
    for (const [name, kind] of [...kinds].sort(() => random() - 0.5)) declare(name, kind);
    const starred = new Set<string>();
    for (const from of FILES.slice(0, position)) {
      const names = [...exported[from]];
      if (chance(0.5)) {
        lines.push(`export * from "./${from}";`);
        names.forEach((name) => starred.add(name));
      }
      if (names.length > 0 && chance(0.6)) {
        const name = pick(names);
        const as = chance(0.6) ? pick([...OVERLOADED, ...SINGLE]) : name;
        list(as, `export { ${name} as ${as} } from "./${from}";`);
      }
    }
    // A file may star one that stars it.
    if (position < FILES.length - 1 && chance(0.1)) lines.push(`export * from "./${pick(FILES.slice(position + 1))}";`);
    exported[file] = new Set([...listed, ...starred]);
    files[file] = `${lines.join("\n")}\nexport {};\n`;
  });
  return files;
}

const pathOf = (file: string) => `/p/${file}.d.ts`;

/** The one name inside a declaration, which is its own. */
function markOf(declaration: ts.DeclarationStatement): string {
  if (ts.isTypeAliasDeclaration(declaration)) return (declaration.type as ts.TypeLiteralNode).members[0].name!.getText();
  if (ts.isClassDeclaration(declaration) || ts.isInterfaceDeclaration(declaration) || ts.isEnumDeclaration(declaration)) {
    return declaration.members[0].name!.getText();
  }
  return (declaration as ts.FunctionDeclaration).parameters[0].name.getText();
}

/** Per file, each exported name with the marks of its declaration; undefined for a program with errors. */
function checked(files: Sources): Map<string, Map<string, string[]>> | undefined {
  const sources = new Map(Object.entries(files).map(([file, text]) => [pathOf(file), ts.createSourceFile(pathOf(file), text, ts.ScriptTarget.ES2022, true)]));
  const host: ts.CompilerHost = {
    getSourceFile: (name) => sources.get(name),
    getDefaultLibFileName: () => "lib.d.ts",
    writeFile: () => undefined,
    getCurrentDirectory: () => "/p",
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (name) => sources.has(name),
    readFile: (name) => sources.get(name)?.text,
    resolveModuleNames: (names) => names.map((name) => ({ resolvedFileName: pathOf(name.slice(2)), extension: ts.Extension.Dts })),
  };
  const built = ts.createProgram([...sources.keys()], { strict: true, noLib: true, types: [], module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }, host);
  if ([...sources.values()].some((source) => built.getSyntacticDiagnostics(source).length + built.getSemanticDiagnostics(source).length > 0)) return undefined;
  const checker = built.getTypeChecker();
  const resolved = (symbol: ts.Symbol) => (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
  const moduleOf = (file: string) => checker.getSymbolAtLocation(sources.get(pathOf(file))!)!;
  const own = (file: string) => moduleOf(file).exports!;
  const starsOf = (file: string) => [...files[file].matchAll(/^export \* from "\.\/(\w+)"/gm)].map((match) => match[1]);
  // The checker keeps the first of two stars that disagree; the module exports neither (ES2015).
  const suppliers = (file: string, name: string, seen: Set<string>): Set<ts.Symbol> => {
    if (seen.has(file)) return new Set();
    seen.add(file);
    const listed = own(file).get(name as ts.__String);
    return listed ? new Set([resolved(listed)]) : new Set(starsOf(file).flatMap((star) => [...suppliers(star, name, seen)]));
  };
  return new Map(
    Object.keys(files).map((file) => [
      file,
      new Map(
        checker.getExportsOfModule(moduleOf(file)).flatMap((symbol): [string, string[]][] => {
          if (suppliers(file, symbol.name, new Set()).size !== 1) return [];
          const marks = (resolved(symbol).declarations ?? []).map((each) =>
            markOf(each as ts.DeclarationStatement),
          );
          return [[symbol.name, marks]];
        }),
      ),
    ]),
  );
}

/** Per library, each visible Dart name with the marks of what it binds: more than one is Dart's AMBIGUOUS_EXPORT. */
function visibleNames(dart: ReadonlyMap<string, string>): (file: string) => Map<string, Set<string>> {
  const declared = new Map<string, Map<string, string>>();
  const markOf = (file: string, name: string): string => {
    const text = dart.get(file) ?? "";
    const line = text.split("\n").find((each) => each.startsWith(`typedef ${name} = `));
    if (!line) return declared.get(file)?.get(name) ?? `nothing called ${name} in ${file}`;
    const [, prefix, target] = /= (?:([\w$]+)\.)?([\w$]+);/.exec(line)!;
    const from = [...text.matchAll(/^import '(\w+)\.dart' (?:show ([^;]+)|as ([\w$]+));/gm)].find(([, , shown, as]) =>
      prefix ? as === prefix : shown?.split(", ").includes(target),
    );
    return markOf(from?.[1] ?? file, target);
  };
  for (const [file, text] of dart) {
    const names = new Map<string, string>();
    for (const [, name, mark] of text.matchAll(/^external void ([\w$]+)\(\w+ ([\w$]+)\);/gm)) names.set(name, mark);
    for (const [, name, body] of text.matchAll(/^(?:extension type|(?:abstract )?class) ([\w$]+)\b(?:[^\n]*)\{\n([\s\S]*?)\n\}/gm)) names.set(name, /get (p_[\w$]+);/.exec(body)![1]);
    declared.set(file, names);
  }
  const own = (file: string) => [...(declared.get(file)?.keys() ?? []), ...[...(dart.get(file) ?? "").matchAll(/^typedef ([\w$]+) = /gm)].map((match) => match[1])];
  const all = new Map([...dart.keys()].map((file) => [file, new Map(own(file).map((name) => [name, new Set([markOf(file, name)])]))]));
  // Over and over, for the stars that form a cycle.
  for (let changed = true; changed; ) {
    changed = false;
    for (const [file, text] of dart) {
      const names = all.get(file)!;
      const mine = new Set(own(file));
      for (const [, from, shown, hidden] of text.matchAll(/^export '(\w+)\.dart'(?: show ([^;]+?))?(?: hide ([^;]+))?;/gm)) {
        for (const [name, marks] of all.get(from) ?? []) {
          if (mine.has(name) || (shown && !shown.split(", ").includes(name)) || hidden?.split(", ").includes(name)) continue;
          const set = names.get(name) ?? new Set<string>();
          names.set(name, set);
          for (const mark of marks) if (!set.has(mark)) changed = !!set.add(mark);
        }
      }
    }
  }
  return (file) => all.get(file) ?? new Map();
}

function problemsOf(dart: ReadonlyMap<string, string>, exported: Map<string, Map<string, string[]>>): string[] {
  const visible = visibleNames(dart);
  const problems: string[] = [];
  const everywhere = new Set([...exported.values()].flatMap((names) => [...names.values()].flat()));
  for (const [file, names] of exported) {
    const dart = visible(file);
    for (const [name, marks] of dart) if (marks.size > 1) problems.push(`${file}: ${name} is ambiguous`);
    const spelling = (name: string) => (name.startsWith("_") ? `JS$${name}` : name);
    for (const [name, marks] of names) {
      for (const mark of marks) {
        const found = [...dart].filter(([, each]) => each.has(mark)).map(([each]) => each);
        // An overload has a suffix, and `_h` is `$h_…` or `JS$_h_…` (HD-30).
        const stem = name.replace(/^_/, "");
        const reached =
          marks.length === 1 ? found.includes(spelling(name)) : found.some((each) => each.replace(/^(JS\$_|\$)/, "").startsWith(`${stem}_`));
        if (!reached) problems.push(`${file}: ${name} (${mark}) is visible as [${found}]`);
      }
    }
    const wanted = new Set([...names.values()].flat());
    for (const [name, marks] of dart) {
      for (const mark of marks) {
        // Something the file declares itself has to be there; anything else exported elsewhere has no business here.
        if (!wanted.has(mark) && everywhere.has(mark) && !mark.startsWith(`p_${file}_`)) problems.push(`${file}: ${name} (${mark}) is not exported`);
      }
    }
  }
  return problems;
}

describe("a library exports what its module exports (D-65)", () => {
  const programs = Array.from({ length: PROGRAMS }, (_, index) => ({ seed: index + 1, files: program(index + 1) })).flatMap(({ seed, files }) => {
    const exported = checked(files);
    return exported ? [{ seed, files, exported }] : [];
  });

  // One run for all of them, each in a directory of its own.
  test.each(TARGETS)("random modules, %s", async (target) => {
    expect(programs.length).toBeGreaterThan(PROGRAMS / 2);
    const sources = programs.flatMap(({ seed, files }) => Object.entries(files).map(([file, text]) => [`/p/${seed}/${file}.d.ts`, text]));
    const result = await generate({
      fileSystem: createMemoryFileSystem(Object.fromEntries(sources)),
      inputs: sources.map(([path]) => path),
      target,
    });
    expect(result.ok).toBe(true);
    const content = new Map(result.files.map((file) => [file.path, file.content]));
    const problems = programs.flatMap(({ seed, files, exported }) =>
      problemsOf(new Map(Object.keys(files).flatMap((file) => {
        const dart = content.get(`${seed}/${file}.dart`);
        return dart === undefined ? [] : [[file, dart]];
      })), exported).map((problem) => `#${seed} ${problem}`),
    );
    expect(problems.slice(0, 20)).toEqual([]);
  }, 60_000);
});

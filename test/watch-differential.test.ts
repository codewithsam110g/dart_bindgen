import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { afterAll, describe, expect, test } from "vitest";
import { toCorePath } from "../src/api/node";
import { Transpiler } from "../src/transpiler";
import { WatchBuild, WatchSession } from "../src/watch";
import { LinkReport } from "../src/engine/phase/linkerPhase";
import { OutputTarget } from "../src/engine/emitter/targets";

/**
 * Differential test for watch mode: after every simulated edit the
 * incremental build must equal a fresh cold compilation of the same files —
 * every Dart output byte for byte, the linked IR, and the link report.
 */

/**
 * These tests run whole compilations many times over, so their timeouts are generous; `pnpm test:coverage`
 * instruments every compilation and runs them several times slower, so it scales the timeouts with
 * DARTIFY_TIMEOUT_SCALE (CI's Node 24 coverage step timed out the scripted edit sequence at 120 s unscaled).
 */
const TIMEOUT_SCALE = Number(process.env.DARTIFY_TIMEOUT_SCALE ?? "1") || 1;
const timeout = (ms: number) => ms * TIMEOUT_SCALE;

const FIXTURE = resolve("def_files/synthetic/watch");
const GLOBALS_FIXTURE = resolve("def_files/synthetic/watch_globals");
const INPUTS = ["base.d.ts", "derived.d.ts", "grand.d.ts", "other.d.ts", "barrel.d.ts", "script.d.ts"];

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, inner) => {
    if (inner instanceof Map) return Object.fromEntries([...inner].sort(([a], [b]) => String(a).localeCompare(String(b))));
    if (inner instanceof Set) return [...inner].sort();
    if (typeof inner === "bigint") return `${inner}n`;
    return inner;
  });
}

function reportView(report: LinkReport): unknown {
  return {
    edges: report.edges,
    results: report.results,
    diagnostics: report.diagnostics,
    moduleExportDiagnostics: report.moduleExportDiagnostics,
    valid: report.valid,
    broken: report.broken,
    aliasesMinted: report.aliasesMinted,
    aliasUseSites: report.aliasUseSites,
    semantic: report.semantic,
  };
}

interface Edit {
  name: string;
  file: string;
  apply: (text: string) => string;
  /** Files the edit creates (they become part of the program via imports). */
  creates?: Record<string, string>;
  /**
   * What the Dart output (every library, joined) must now say, besides equalling a cold build; the root the
   * run generated under is given where there is one.
   */
  check?: (dart: string, jsRoot?: string) => void;
}

const replace = (from: string | RegExp, to: string) => (text: string) => {
  const next = text.replace(from, to);
  if (next === text) throw new Error(`edit did not apply: ${String(from)}`);
  return next;
};

const EDITS: Edit[] = [
  { name: "inheritance: add a member to the root class", file: "base.d.ts", apply: replace("  name: string;\n", "  name: string;\n  age: number;\n") },
  { name: "generics: change a default type argument", file: "base.d.ts", apply: replace("Animal<T = string>", "Animal<T = number>") },
  { name: "inheritance: widen an overridden method", file: "base.d.ts", apply: replace("feed(food: T): void;", "feed(food: T, extra?: string): void;") },
  { name: "typeof: change a const's literal type", file: "base.d.ts", apply: replace("LIMIT: 10;", 'LIMIT: "ten";') },
  { name: "typeof: change an enum member value", file: "base.d.ts", apply: replace("High = 4,", "High = 7,") },
  { name: "merging: add a reopened interface", file: "base.d.ts", apply: (text) => `${text}\nexport interface Config {\n  c: boolean;\n}\n` },
  { name: "merging: remove a reopened interface", file: "base.d.ts", apply: replace("export interface Config {\n  b: number;\n}\n", "") },
  {
    name: "merging: remove the constructor companion",
    file: "base.d.ts",
    apply: replace(/export declare var Widget: \{[\s\S]*?\};\n/, ""),
  },
  {
    name: "merging: restore the constructor companion",
    file: "base.d.ts",
    apply: (text) => `${text}\nexport declare var Widget: {\n  new (label: string): WidgetType;\n  prototype: WidgetType;\n};\n`,
  },
  { name: "generics: tighten a bound and default", file: "derived.d.ts", apply: replace("Box<T extends Shape = Shape>", "Box<T extends Bone = Bone>") },
  { name: "inheritance: change a heritage clause", file: "derived.d.ts", apply: replace("extends Animal<Bone>", "extends Animal<Shape>") },
  { name: "binding: rename a root interface", file: "base.d.ts", apply: replace("export interface Shape {", "export interface Shape2 {") },
  { name: "binding: rename it back", file: "base.d.ts", apply: replace("export interface Shape2 {", "export interface Shape {") },
  { name: "re-exports: a second source supplies Bone", file: "other.d.ts", apply: (text) => `${text}\nexport interface Bone {\n  other: true;\n}\n` },
  { name: "re-exports: drop a star re-export", file: "barrel.d.ts", apply: replace('export * from "./other";\n', "") },
  { name: "re-exports: restore it", file: "barrel.d.ts", apply: replace('export * from "./derived";\n', 'export * from "./derived";\nexport * from "./other";\n') },
  { name: "globals: edit the script file", file: "script.d.ts", apply: replace("  x: number;\n", "  x: number;\n  y: string;\n") },
  { name: "locations: shift every line of a file", file: "derived.d.ts", apply: (text) => `\n\n// moved\n\n${text}` },
  { name: "inheritance: edit the grandchild", file: "grand.d.ts", apply: replace("play(): void;", "play(speed: number): void;") },
  // Generic type environments: what a subclass inherits is written through its heritage.
  {
    name: "generics: this and a hoisted literal over the class parameter reach the subclasses",
    file: "base.d.ts",
    apply: replace("  feed(food: T, extra?: string): void;\n", "  feed(food: T, extra?: string): void;\n  self(): this;\n  wrap(x: { held: T }): { held: T };\n"),
  },
  { name: "generics: an inherited constructor follows the superclass's parameters", file: "base.d.ts", apply: replace("  constructor(name: string);\n", "  constructor(name: string, seed?: T);\n") },
  { name: "generics: a raw heritage takes the default for the inherited constructor", file: "derived.d.ts", apply: replace("extends Animal<Shape>", "extends Animal") },
  { name: "generics: the heritage argument is back", file: "derived.d.ts", apply: replace("extends Animal {", "extends Animal<Shape> {") },
  {
    name: "generics: a nullable alias and a function using it",
    file: "base.d.ts",
    apply: (text) => `${text}\nexport type Maybe<T> = T | null;\nexport declare function maybe(x: Maybe<string>): Maybe<number>;\n`,
  },
  { name: "generics: the alias becomes dynamic and drops its arguments", file: "base.d.ts", apply: replace("export type Maybe<T> = T | null;", "export type Maybe<T> = any;") },
  { name: "generics: a default now names an earlier parameter", file: "base.d.ts", apply: replace("export type Pair<A, B = A> =", "export type Pair<A, B = A[]> =") },
  // A function alias gains `| null`, and a generic construct signature maps to its class (or stops doing so).
  {
    name: "generics: a function alias and a use of it",
    file: "base.d.ts",
    apply: (text) => `${text}\nexport type Handler<T> = (x: T) => void;\nexport declare function handle(h: Handler<string>): void;\n`,
  },
  {
    name: "generics: the function alias becomes nullable",
    file: "base.d.ts",
    apply: replace("export type Handler<T> = (x: T) => void;", "export type Handler<T> = ((x: T) => void) | null;"),
  },
  {
    name: "generics: a generic construct signature on a class",
    file: "base.d.ts",
    apply: (text) =>
      `${text}\nexport interface Holder<T> {\n  v: T;\n}\nexport declare var Holder: {\n  new <U>(x: U): Holder<U>;\n};\n`,
  },
  {
    name: "generics: a subclass inherits it through its heritage",
    file: "derived.d.ts",
    apply: (text) =>
      `${text.replace("import { Animal,", "import { Animal, Holder,")}\nexport declare class HolderKid extends Holder<string> {}\n`,
  },
  { name: "generics: its return type no longer ties the parameter", file: "base.d.ts", apply: replace("new <U>(x: U): Holder<U>;", "new <U>(x: U): Holder<U[]>;") },
  {
    name: "files: import a new file",
    file: "derived.d.ts",
    creates: { "extra.d.ts": "export interface Extra {\n  e: number;\n}\n" },
    apply: (text) => `import { Extra } from "./extra";\n${text}\nexport declare function extra(): Extra;\n`,
  },
  { name: "files: edit the new file", file: "extra.d.ts", apply: replace("  e: number;\n", "  e: number;\n  f?: string;\n") },
  // Syntax errors are generation failures in both modes (HD-13): the same
  // failures, in the same order, and no writes.
  { name: "syntax: break an imported dependency", file: "extra.d.ts", apply: (text) => `${text}export declare function broken(x: number: string;\n` },
  { name: "syntax: break an input as well", file: "other.d.ts", apply: (text) => `${text}export interface Open { a: string\n` },
  { name: "syntax: repair the dependency", file: "extra.d.ts", apply: replace("export declare function broken(x: number: string;\n", "") },
  { name: "syntax: repair the input", file: "other.d.ts", apply: replace("export interface Open { a: string\n", "") },
  {
    name: "files: stop importing it",
    file: "derived.d.ts",
    apply: (text) => text.replace('import { Extra } from "./extra";\n', "").replace("export declare function extra(): Extra;\n", ""),
  },
  { name: "kinds: an interface becomes a class", file: "base.d.ts", apply: replace("export interface Shape {\n  id: string;\n}", "export declare class Shape {\n  id: string;\n}") },
  { name: "typeof: a const becomes a variable", file: "base.d.ts", apply: replace('export declare const LIMIT: "ten";', "export declare let LIMIT: number;") },
  {
    name: "structural: add a shape a class satisfies",
    file: "other.d.ts",
    apply: (text) => `${text}\nexport interface Named {\n  readonly name: string;\n  readonly id?: string;\n}\n`,
  },
  { name: "structural: the shape grows past the class", file: "other.d.ts", apply: replace("  readonly id?: string;\n", "  readonly id?: string;\n  readonly extra: number;\n") },
  { name: "structural: the class grows to fit again", file: "base.d.ts", apply: replace("  name: string;\n", "  name: string;\n  extra: number;\n  id?: string;\n") },
  { name: "no-op: identical rewrite", file: "base.d.ts", apply: (text) => text },
  // Keys package:js cannot express (HD-26): a key is edited into one, and back. Statics and enum members become
  // top-level accessors of their library and read their owner's object; an instance member moves into the class's
  // extension, which every subclass's output depends on.
  {
    name: "keys: an instance key becomes a dotted one",
    file: "base.d.ts",
    apply: replace("  name: string;\n", '  "na.me": string;\n'),
    check: (dart) => expect(dart).toContain('getProperty<String>(this, "na.me")'),
  },
  {
    name: "keys: a static becomes a hyphenated one",
    file: "base.d.ts",
    apply: replace("  static count: number;\n", '  static "co-unt": number;\n'),
    check: (dart) => expect(dart).toContain('getProperty<num>(_Animal$object, "co-unt")'),
  },
  {
    name: "keys: an enum member becomes a hyphenated one",
    file: "base.d.ts",
    apply: replace("  Low,\n", '  "lo-w",\n'),
    check: (dart) => expect(dart).toContain('getProperty<num>(_Level$object, "lo-w")'),
  },
  {
    name: "keys: the instance key is an identifier again",
    file: "base.d.ts",
    apply: replace('  "na.me": string;\n', "  name: string;\n"),
    check: (dart) => expect(dart).not.toContain('"na.me"'),
  },
  {
    name: "keys: the static and the enum member are identifiers again",
    file: "base.d.ts",
    apply: (text) => text.replace('  static "co-unt": number;\n', "  static count: number;\n").replace('  "lo-w",\n', "  Low,\n"),
    check: (dart) => expect(dart).not.toContain("$object"),
  },
  // D-48: what a type keeps of its heritage, and what it calls a member, depends on the superclass in another file.
  { name: "kinds: the root class gains a method", file: "base.d.ts", apply: replace("  feed(food: T, extra?: string): void;\n", "  feed(food: T, extra?: string): void;\n  describe(): string;\n") },
  {
    name: "kinds: a subclass in another file declares it as a property, which becomes JS$describe",
    file: "derived.d.ts",
    apply: replace("  bark(times?: number): string;\n", "  bark(times?: number): string;\n  describe: string;\n"),
    check: (dart) => expect(dart).toContain("JS$describe"),
  },
  {
    name: "kinds: the root class's member is a property too, so the subclass keeps its plain name",
    file: "base.d.ts",
    apply: replace("  describe(): string;\n", "  describe: string;\n"),
    check: (dart) => expect(dart).not.toContain("JS$describe"),
  },
];

/**
 * Edits to export lists. They change other files' output without touching
 * those files (a name's runtime path comes from whoever exports it, a public
 * name is declared from the declaration it points at), which is what a cache
 * keyed on the edited file alone would get wrong (HD-17, HD-18, D-16).
 */
const EXPORT_EDITS: Edit[] = [
  // The barrel already star-exports `unbox`; a name that sorts before it takes over as the path.
  { name: "exports: a re-export under a second name is added", file: "barrel.d.ts", apply: (text) => `${text}export { unbox as aaUnbox } from "./derived";\n` },
  { name: "exports: the public name is renamed", file: "barrel.d.ts", apply: replace("unbox as aaUnbox", "unbox as aaUnboxed") },
  {
    name: "exports: a new file re-exports that name, two hops from the declaration",
    file: "grand.d.ts",
    creates: { "chain.d.ts": 'export { aaUnboxed as viaChain } from "./barrel";\n' },
    apply: (text) => `${text}export * from "./chain";\n`,
  },
  { name: "exports: the signature behind a second binding changes", file: "derived.d.ts", apply: replace("export declare function unbox<T extends Shape>(box: Box<T>): T;", "export declare function unbox<T extends Shape>(box: Box<T>, strict?: boolean): T;") },
  { name: "exports: a type gets a second public name", file: "barrel.d.ts", apply: (text) => `${text}export { Shape as Form } from "./base";\n` },
  { name: "exports: that name is renamed", file: "barrel.d.ts", apply: replace("Shape as Form", "Shape as Figure") },
  { name: "exports: the declaration changes under it", file: "base.d.ts", apply: replace("export interface Shape {\n  id: string;\n}", "export interface Shape {\n  id: string;\n  tag?: number;\n}") },
  { name: "exports: an import is exported (import, then export)", file: "barrel.d.ts", apply: (text) => `import { Level } from "./base";\n${text}export { Level as Tier };\n` },
  { name: "exports: a declaration is exported only under an alias", file: "other.d.ts", apply: (text) => `${text}declare function secret(): void;\nexport { secret as revealed };\n` },
  { name: "exports: that alias is renamed", file: "other.d.ts", apply: replace("secret as revealed", "secret as shown") },
  // A name `package:js` cannot express as a path (HD-27): a route a root makes into `Root.se-cret`. The function
  // and its second binding both move to js_util under a root, and back; bare, nothing changes.
  {
    name: "exports: the alias becomes a quoted name that is not an identifier",
    file: "other.d.ts",
    apply: replace("secret as shown", 'secret as "se-cret"'),
    check: (dart, jsRoot) => {
      if (!jsRoot) return;
      expect(dart).toContain('callMethod<void>(_secret$object, "se-cret", [])');
      expect(dart).toContain('callMethod<void>(_JS$se_cret$object, "se-cret", [])');
      expect(dart).not.toContain(`@JS("${jsRoot}.se-cret")`);
    },
  },
  {
    name: "exports: the quoted name is an identifier again",
    file: "other.d.ts",
    apply: replace('secret as "se-cret"', "secret as shown"),
    check: (dart, jsRoot) => {
      expect(dart).not.toContain("se-cret");
      if (jsRoot) expect(dart).toContain(`@JS("${jsRoot}.shown")`);
    },
  },
  { name: "exports: a namespace re-export is added", file: "barrel.d.ts", apply: (text) => `${text}export * as inner from "./other";\n` },
  { name: "exports: the namespace re-export is removed", file: "barrel.d.ts", apply: replace('export * as inner from "./other";\n', "") },
  { name: "exports: the renamed re-export is removed", file: "barrel.d.ts", apply: replace('export { unbox as aaUnboxed } from "./derived";\n', "") },
  { name: "exports: the import-then-export is removed", file: "barrel.d.ts", apply: (text) => text.replace('import { Level } from "./base";\n', "").replace("export { Level as Tier };\n", "") },
  { name: "exports: a default export is added to an input", file: "other.d.ts", apply: (text) => `${text}export default function entry(): void;\n` },
  { name: "exports: the alias-only declaration is removed", file: "other.d.ts", apply: (text) => text.replace("declare function secret(): void;\n", "").replace("export { secret as shown };\n", "") },
];

describe("watch mode equals a cold compilation after every edit", () => {
  const roots: string[] = [];
  afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

  async function expectEquivalent(
    build: WatchBuild,
    files: string[],
    outDir: string,
    label: string,
    jsRoot?: string,
    target?: OutputTarget,
    compareResolution?: boolean,
  ) {
    const options = { files, outDir, ...(jsRoot ? { jsRoot } : {}), ...(target ? { target } : {}) };
    const fresh = await new Transpiler(options).render();
    const freshProgram = (await new Transpiler(options).analyzeProgram()).program;
    const dart = (map: Map<string, { content: string }>) =>
      Object.fromEntries([...map].map(([path, file]) => [path, file.content]).sort());
    expect(dart(build.files), `${label}: Dart output`).toEqual(dart(fresh.files));
    expect(canonical(build.program.symbols), `${label}: linked IR`).toBe(canonical(freshProgram.symbols));
    expect(canonical(reportView(build.analysis.link)), `${label}: link report`).toBe(
      canonical(reportView(fresh.analysis.link)),
    );
    // The export graph's product: the same routes and public names either way.
    expect(canonical(build.program.moduleExports), `${label}: export graph`).toBe(
      canonical(freshProgram.moduleExports),
    );
    const diagnostics = (map: Map<string, { diagnostics: unknown[] }>) =>
      Object.fromEntries([...map].map(([path, file]) => [path, file.diagnostics]).sort());
    expect(diagnostics(build.files), `${label}: backend diagnostics`).toEqual(diagnostics(fresh.files));
    expect(build.analysis.generation, `${label}: generation diagnostics`).toEqual(fresh.analysis.generation);
    // I-11: a file leaving or joining the program is visible in the resolution
    // report too — the dependency lists and the unresolved references.
    if (compareResolution) {
      expect(canonical(build.analysis.resolution), `${label}: resolution report`).toBe(
        canonical(fresh.analysis.resolution),
      );
    }
  }

  /**
   * The scripted edit sequence for an output target. The `check`s spell package:js output, so they run
   * for it alone; the js_interop backend is held to equality with its own cold build (D-06).
   */
  async function runScriptedEdits(target?: OutputTarget) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-"));
    roots.push(root);
    cpSync(FIXTURE, root, { recursive: true });
    const files = INPUTS.map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir, ...(target ? { target } : {}) });

    await expectEquivalent(await session.build(), files, outDir, "initial build", undefined, target);
    for (const edit of EDITS) {
      for (const [name, content] of Object.entries(edit.creates ?? {})) {
        writeFileSync(join(root, name), content);
      }
      const path = join(root, edit.file);
      expect(existsSync(path), edit.name).toBe(true);
      writeFileSync(path, edit.apply(readFileSync(path, "utf8")));
      const build = await session.build([path, ...Object.keys(edit.creates ?? {}).map((name) => join(root, name))]);
      await expectEquivalent(build, files, outDir, edit.name, undefined, target);
      if (target !== "js_interop") edit.check?.([...build.files.values()].map((file) => file.content).join("\n"));
    }
  }

  test("the scripted edit sequence", () => runScriptedEdits("package:js"), timeout(120_000));

  test("the scripted edit sequence, dart:js_interop output", () => runScriptedEdits("js_interop"), timeout(120_000));

  async function runExportEdits(jsRoot: string | undefined, target?: OutputTarget) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-exports-"));
    roots.push(root);
    cpSync(FIXTURE, root, { recursive: true });
    const files = INPUTS.map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir, ...(jsRoot ? { jsRoot } : {}), ...(target ? { target } : {}) });
    await expectEquivalent(await session.build(), files, outDir, "initial build", jsRoot, target);
    for (const edit of EXPORT_EDITS) {
      for (const [name, content] of Object.entries(edit.creates ?? {})) writeFileSync(join(root, name), content);
      const path = join(root, edit.file);
      writeFileSync(path, edit.apply(readFileSync(path, "utf8")));
      const changed = [path, ...Object.keys(edit.creates ?? {}).map((name) => join(root, name))];
      const build = await session.build(changed);
      await expectEquivalent(build, files, outDir, edit.name, jsRoot, target);
      if (target !== "js_interop") edit.check?.([...build.files.values()].map((file) => file.content).join("\n"), jsRoot);
    }
  }

  /**
   * Libraries named with characters a URI or a Dart string treats specially (HG-5, `CA-11`, `DAR-014`): the
   * imports one library writes for another are spelled from its file name, so an edit to that file must
   * re-render, and re-spell, exactly what a cold build does.
   */
  test("edits to files named with a quote, a dollar, a hash, a percent, a space and a non-ASCII letter", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-names-"));
    roots.push(root);
    const names = [
      { file: "it's.d.ts", type: "Quote" },
      { file: "cost$x.d.ts", type: "Cost" },
      { file: "a#b.d.ts", type: "Hash" },
      { file: "a%41b.d.ts", type: "Percent" },
      { file: "a b.d.ts", type: "Space" },
      { file: "\u00fc.d.ts", type: "Umlaut" },
    ];
    for (const { file, type } of names) writeFileSync(join(root, file), `export interface ${type} {\n  value: number;\n}\n`);
    writeFileSync(
      join(root, "main.d.ts"),
      [
        ...names.map(({ file, type }) => `import { ${type} } from "./${file.replace(/\.d\.ts$/, "")}";`),
        ...names.map(({ type }) => `export declare function use${type}(x: ${type}): ${type};`),
        "",
      ].join("\n"),
    );
    const files = [...names.map(({ file }) => file), "main.d.ts"].map((file) => join(root, file));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir });
    const edit = async (label: string, file: string, apply: (text: string) => string) => {
      const path = join(root, file);
      writeFileSync(path, apply(readFileSync(path, "utf8")));
      const build = await session.build([path]);
      await expectEquivalent(build, files, outDir, label);
      return build;
    };

    const initial = await session.build();
    await expectEquivalent(initial, files, outDir, "initial build");
    const mainOf = (build: WatchBuild) => [...build.files].find(([path]) => path.endsWith("main.dart"))![1].content;
    expect(mainOf(initial)).toContain("import 'a%23b.dart' show Hash;");
    expect(mainOf(initial)).toContain("import 'it\\'s.dart' show Quote;");
    expect(mainOf(initial)).toContain("import 'cost\\$x.dart' show Cost;");
    expect(mainOf(initial)).toContain("import 'a%2541b.dart' show Percent;");
    expect(mainOf(initial)).toContain("import 'a%20b.dart' show Space;");
    expect(mainOf(initial)).toContain("import '%C3%BC.dart' show Umlaut;");

    const grown = await edit("a member is added to the file named with a hash", "a#b.d.ts", replace("  value: number;\n", "  value: number;\n  extra: string;\n"));
    expect([...grown.files].find(([path]) => path.endsWith("a#b.dart"))![1].content).toContain("String get extra");
    await edit("the file named with a quote is rewritten", "it's.d.ts", (text) => `${text}export declare function more(): Quote;\n`);
    await edit("the file named with a dollar gains an import of the file named with a space", "cost$x.d.ts", (text) => `import { Space } from "./a b";\n${text}export declare function link(x: Space): Cost;\n`);
    const linked = await edit("main imports a name the hash file now exports", "main.d.ts", (text) => `${text}export declare function twice(x: Hash, y: Hash): void;\n`);
    expect(mainOf(linked)).toContain("external void twice(Hash x, Hash y);");
    await edit("the file named with a percent loses its member", "a%41b.d.ts", replace("  value: number;\n", ""));
  }, timeout(120_000));

  test("export-list edits, with a root", async () => {
    await runExportEdits("Root", "package:js");
  }, timeout(120_000));

  test("export-list edits, without a root", async () => {
    await runExportEdits(undefined, "package:js");
  }, timeout(120_000));

  test("export-list edits, dart:js_interop output, with a root", async () => {
    await runExportEdits("Root", "js_interop");
  }, timeout(120_000));

  test("export-list edits, dart:js_interop output, without a root", async () => {
    await runExportEdits(undefined, "js_interop");
  }, timeout(120_000));

  /**
   * Global declarations merged across files (HD-06): the owner is the first
   * declaring file in the run's file order, so a part added, a member changed
   * or an owner removed moves what every other file emits. The session names
   * its inputs by glob so the edits can add and delete whole files.
   */
  test("global merge edits: parts added, owners removed, members changed", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-globals-"));
    roots.push(root);
    cpSync(GLOBALS_FIXTURE, root, { recursive: true });
    const files = [join(root, "*.d.ts")];
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir });

    const write = (name: string, text: string) => writeFileSync(join(root, name), text);
    const edit = (name: string, apply: (text: string) => string) =>
      write(name, apply(readFileSync(join(root, name), "utf8")));
    const remove = (name: string) => unlinkSync(join(root, name));
    const settingsOf = (member: string) => replace("interface Settings {\n", `interface Settings {\n  ${member}\n`);

    const edits: { name: string; run: () => void; touched: string[] }[] = [
      {
        name: "a third part is added (sorts last)",
        run: () => write("z_extra.d.ts", "interface Settings {\n  extra: boolean;\n}\ndeclare function useExtra(s: Settings): void;\n"),
        touched: ["z_extra.d.ts"],
      },
      { name: "a member is added to a non-owner part", run: () => edit("b.d.ts", settingsOf("y: string;")), touched: ["b.d.ts"] },
      { name: "a member is added to the owner part", run: () => edit("a.d.ts", settingsOf("age: number;")), touched: ["a.d.ts"] },
      {
        name: "a part is added that sorts first (ownership moves to it)",
        run: () => write("0_first.d.ts", "interface Settings {\n  first: number;\n}\ndeclare var marker: number;\n"),
        touched: ["0_first.d.ts"],
      },
      {
        name: "the owner's part is removed (ownership moves on)",
        run: () => edit("0_first.d.ts", replace("interface Settings {\n  first: number;\n}\n", "")),
        touched: ["0_first.d.ts"],
      },
      { name: "the owner file is deleted", run: () => remove("a.d.ts"), touched: ["a.d.ts"] },
      {
        name: "the owner file is restored",
        run: () =>
          write(
            "a.d.ts",
            "interface Settings {\n  theme: string;\n}\ndeclare function configure(s: Settings): void;\ndeclare namespace NS {\n  interface Opt {\n    a: number;\n  }\n}\n",
          ),
        touched: ["a.d.ts"],
      },
      {
        name: "the declare global part changes",
        run: () => edit("m.d.ts", replace("    locale: string;\n", "    locale: string;\n    region?: string;\n")),
        touched: ["m.d.ts"],
      },
      {
        name: "the module stops declaring a global",
        run: () => edit("m.d.ts", replace(/declare global \{[\s\S]*?\n\}\n/, "")),
        touched: ["m.d.ts"],
      },
      {
        name: "the module declares it again",
        run: () => edit("m.d.ts", (text) => `${text}declare global {\n  interface Settings {\n    locale: string;\n  }\n}\n`),
        touched: ["m.d.ts"],
      },
      {
        name: "a same-named value in another file joins the symbol",
        run: () => write("v.d.ts", "declare var Settings: { defaults(): Settings; LEVEL: number };\n"),
        touched: ["v.d.ts"],
      },
      { name: "that value is deleted", run: () => remove("v.d.ts"), touched: ["v.d.ts"] },
      {
        name: "an overload is added in a third file",
        run: () => edit("z_extra.d.ts", (text) => `${text}declare function configure(s: Settings, n: number, m: number): void;\n`),
        touched: ["z_extra.d.ts"],
      },
      {
        name: "an ordinary module changes",
        run: () => edit("plain.d.ts", replace("export declare function plain", "export declare function other(): void;\nexport declare function plain")),
        touched: ["plain.d.ts"],
      },
      { name: "identical rewrite of the owner", run: () => edit("a.d.ts", (text) => text), touched: ["a.d.ts"] },
    ];

    await expectEquivalent(await session.build(), files, outDir, "initial build");
    for (const step of edits) {
      step.run();
      const build = await session.build(step.touched.map((name) => join(root, name)));
      await expectEquivalent(build, files, outDir, step.name);
    }
  }, timeout(120_000));

  /**
   * Augmentations of lib types the backend lowers to Dart SDK types (HD-23) and
   * identical redeclarations of one global (HD-06). Both change what *other*
   * files emit: a module's `Array<string>` is the lib's reference until a script
   * file augments `Array`, then the project's, and the owner of a repeated
   * `declare var` is whichever file sorts first.
   */
  test("lib-type augmentation, identical redeclaration and cross-file companion edits", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-augment-"));
    roots.push(root);
    cpSync(GLOBALS_FIXTURE, root, { recursive: true });
    const files = [join(root, "*.d.ts")];
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir });

    const write = (name: string, text: string) => writeFileSync(join(root, name), text);
    const edit = (name: string, apply: (text: string) => string) =>
      write(name, apply(readFileSync(join(root, name), "utf8")));
    const remove = (name: string) => unlinkSync(join(root, name));

    const edits: { name: string; run: () => void; touched: string[] }[] = [
      {
        name: "a module starts using Array<string> (no augmentation yet)",
        run: () => edit("plain.d.ts", replace("  settings: Settings;\n", "  settings: Settings;\n  items: Array<string>;\n")),
        touched: ["plain.d.ts"],
      },
      {
        name: "a script file augments Array: an extension on List, the module's type stays List<String>",
        run: () => write("arr.d.ts", "interface Array<T> {\n  second(): T;\n}\ndeclare function useArr(a: Array<string>): string[];\n"),
        touched: ["arr.d.ts"],
      },
      {
        name: "a collection-typed member is added to the augmentation",
        run: () => edit("arr.d.ts", replace("  second(): T;\n", "  second(): T;\n  words(): string[];\n  grid: number[][];\n")),
        touched: ["arr.d.ts"],
      },
      {
        name: "a declare global block in a module augments Array too",
        run: () => edit("m.d.ts", (text) => `${text}declare global {\n  interface Array<T> {\n    third(): T;\n  }\n}\n`),
        touched: ["m.d.ts"],
      },
      {
        name: "a String augmentation is added",
        run: () => write("str.d.ts", "interface String {\n  shout(): string;\n}\ndeclare function describe(s: String): string;\n"),
        touched: ["str.d.ts"],
      },
      {
        name: "a Window interface and its value companion arrive in one file",
        run: () =>
          write(
            "win.d.ts",
            "interface Window {\n  prop: string;\n}\ndeclare var Window: {\n  prototype: Window;\n  new (): Window;\n  extra: number;\n};\n",
          ),
        touched: ["win.d.ts"],
      },
      {
        name: "the companion is removed: the interface alone is the extension",
        run: () => edit("win.d.ts", replace(/declare var Window: \{[\s\S]*?\};\n/, "")),
        touched: ["win.d.ts"],
      },
      {
        name: "the Array augmentation file is removed: Array<string> is the lib's reference again",
        run: () => remove("arr.d.ts"),
        touched: ["arr.d.ts"],
      },
      {
        name: "the declare global part is dropped too",
        run: () => edit("m.d.ts", replace(/declare global \{\n  interface Array<T> \{[\s\S]*?\n  \}\n\}\n/, "")),
        touched: ["m.d.ts"],
      },
      {
        name: "a declare var is written in one file",
        run: () => write("d1.d.ts", "declare var shared: number;\ndeclare function same(x: number): string;\n"),
        touched: ["d1.d.ts"],
      },
      {
        name: "the identical declarations appear in a second file: one binding, owned by the first",
        run: () => write("d2.d.ts", "declare var shared: number;\ndeclare function same(x: number): string;\ndeclare function user(): number;\n"),
        touched: ["d2.d.ts"],
      },
      {
        name: "a third file repeats only the function",
        run: () => write("d3.d.ts", "declare function same(x: number): string;\n"),
        touched: ["d3.d.ts"],
      },
      {
        name: "the second file's variable stops being identical (a conflict stays visible)",
        run: () => edit("d2.d.ts", replace("declare var shared: number;", "declare var shared: string;")),
        touched: ["d2.d.ts"],
      },
      {
        name: "it is identical again",
        run: () => edit("d2.d.ts", replace("declare var shared: string;", "declare var shared: number;")),
        touched: ["d2.d.ts"],
      },
      {
        name: "the owner of the repeated declarations is deleted: the next file owns them",
        run: () => remove("d1.d.ts"),
        touched: ["d1.d.ts"],
      },
      {
        name: "an overload is added in the third file",
        run: () => edit("d3.d.ts", (text) => `${text}declare function same(x: string): string;\n`),
        touched: ["d3.d.ts"],
      },
      // An interface and its constructor-shaped value in different files are one
      // declaration; the companion file arriving or leaving changes the class the
      // other file emits, and whichever sorts first owns it.
      {
        name: "an interface is declared in a script file",
        run: () => write("ctr_a.d.ts", "interface Counter {\n  value: number;\n}\ndeclare function useCounter(c: Counter): void;\n"),
        touched: ["ctr_a.d.ts"],
      },
      {
        name: "its constructor-shaped value arrives in another file: one class, with the constructor and statics",
        run: () =>
          write(
            "ctr_b.d.ts",
            "declare var Counter: {\n  prototype: Counter;\n  new (start: number): Counter;\n  zero(): Counter;\n};\n",
          ),
        touched: ["ctr_b.d.ts"],
      },
      {
        name: "a static is added to the companion file",
        run: () => edit("ctr_b.d.ts", replace("  zero(): Counter;\n", "  zero(): Counter;\n  DEFAULT: number;\n")),
        touched: ["ctr_b.d.ts"],
      },
      { name: "the companion file is removed", run: () => remove("ctr_b.d.ts"), touched: ["ctr_b.d.ts"] },
      {
        name: "the companion comes back in a file that sorts first (ownership moves)",
        run: () =>
          write("0_ctr.d.ts", "declare var Counter: {\n  prototype: Counter;\n  new (start: number): Counter;\n  zero(): Counter;\n};\n"),
        touched: ["0_ctr.d.ts"],
      },
      { name: "that file is removed again", run: () => remove("0_ctr.d.ts"), touched: ["0_ctr.d.ts"] },
      {
        name: "the Window interface's value arrives in another file: still the one extension",
        run: () => write("win_value.d.ts", "declare var Window: {\n  prototype: Window;\n  new (): Window;\n  extra: number;\n};\n"),
        touched: ["win_value.d.ts"],
      },
      { name: "the Window value file is removed", run: () => remove("win_value.d.ts"), touched: ["win_value.d.ts"] },
      { name: "identical rewrite of the owner", run: () => edit("d2.d.ts", (text) => text), touched: ["d2.d.ts"] },
    ];

    await expectEquivalent(await session.build(), files, outDir, "initial build");
    for (const step of edits) {
      step.run();
      const build = await session.build(step.touched.map((name) => join(root, name)));
      await expectEquivalent(build, files, outDir, step.name);
    }
  }, timeout(120_000));

  /**
   * The JavaScript Date is a `JSDate` in the shared support library (HD-24). A
   * library that starts or stops using it changes its own imports and exports
   * and nothing else, but whether the support file exists at all depends on
   * every library: it stays while any library uses a support name, and goes with
   * the last one. Edits add a Date use to a program that already uses support,
   * remove uses one by one, and remove the last (the single-library to
   * shared-support transition, which the file count decides, is not exercised).
   */
  test("support library edits: a Date use added to a program that already uses support, and the last one removed", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-date-"));
    roots.push(root);
    const files = [join(root, "*.d.ts")];
    const outDir = join(root, "out");
    const write = (name: string, text: string) => writeFileSync(join(root, name), text);
    const edit = (name: string, apply: (text: string) => string) =>
      write(name, apply(readFileSync(join(root, name), "utf8")));
    write("a.d.ts", "export declare function load(): Promise<string>;\n");
    write("b.d.ts", "export declare function plain(): number;\n");
    const session = new WatchSession({ files, outDir });

    // `support`: whether the shared support library exists after the edit.
    const edits: { name: string; run: () => void; touched: string[]; support: boolean }[] = [
      {
        name: "a Date use is added to a library of a program that already uses support (Promise)",
        run: () => edit("b.d.ts", (text) => `${text}export declare function when(): Date;\n`),
        touched: ["b.d.ts"],
        support: true,
      },
      {
        name: "the Promise use is removed: the support library stays for the Date use",
        run: () => write("a.d.ts", "export declare function load(): string;\n"),
        touched: ["a.d.ts"],
        support: true,
      },
      {
        name: "a second library uses Date, nullable",
        run: () => edit("a.d.ts", (text) => `${text}export declare function maybe(): Date | null;\n`),
        touched: ["a.d.ts"],
        support: true,
      },
      {
        name: "the first library stops using Date: the second still does",
        run: () => write("b.d.ts", "export declare function plain(): number;\n"),
        touched: ["b.d.ts"],
        support: true,
      },
      {
        name: "the last Date use is removed: no library uses support, the support file goes",
        run: () => write("a.d.ts", "export declare function load(): string;\n"),
        touched: ["a.d.ts"],
        support: false,
      },
      {
        name: "a Date use comes back: the support file is back",
        run: () => edit("b.d.ts", (text) => `${text}export declare function when(): Date[];\n`),
        touched: ["b.d.ts"],
        support: true,
      },
      {
        name: "a script file augments Date: one extension on JSDate, imported from the support library",
        run: () => write("c.d.ts", "interface Date {\n  shifted(): Date;\n}\ndeclare function nextDay(d: Date): Date;\n"),
        touched: ["c.d.ts"],
        support: true,
      },
      {
        name: "a member is added to the augmentation",
        run: () => edit("c.d.ts", replace("  shifted(): Date;\n", "  shifted(): Date;\n  readonly epochDays: number;\n")),
        touched: ["c.d.ts"],
        support: true,
      },
      {
        name: "the Date use in the module is removed: the augmentation alone keeps the support file",
        run: () => write("b.d.ts", "export declare function plain(): number;\n"),
        touched: ["b.d.ts"],
        support: true,
      },
      {
        name: "the augmentation is removed: nothing uses support",
        run: () => write("c.d.ts", "declare function nextDay(d: number): number;\n"),
        touched: ["c.d.ts"],
        support: false,
      },
      {
        name: "a library declares its own JSDate while another uses Date",
        run: () => {
          write("c.d.ts", "export declare class JSDate { label: string }\nexport declare function mine(d: Date): JSDate;\n");
          edit("a.d.ts", (text) => `${text}export declare function stamp(): Date;\n`);
        },
        touched: ["c.d.ts", "a.d.ts"],
        support: true,
      },
      { name: "identical rewrite", run: () => edit("c.d.ts", (text) => text), touched: ["c.d.ts"], support: true },
    ];

    await expectEquivalent(await session.build(), files, outDir, "initial build");
    for (const step of edits) {
      step.run();
      const build = await session.build(step.touched.map((name) => join(root, name)));
      await expectEquivalent(build, files, outDir, step.name);
      const hasSupport = [...build.files.keys()].some((path) => path.endsWith("dart_bindgen_support.dart"));
      expect(hasSupport, `${step.name}: support library present`).toBe(step.support);
    }
  }, timeout(120_000));

  /** Edits real corpora, comparing every incremental build with a cold one. */
  async function runCorpus(source: string, inputs: string[], edits: Edit[]) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-corpus-"));
    roots.push(root);
    cpSync(resolve(source), root, { recursive: true });
    const files = inputs.map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir, write: false });
    await session.build();
    for (const edit of edits) {
      const path = join(root, edit.file);
      writeFileSync(path, edit.apply(readFileSync(path, "utf8")));
      await expectEquivalent(await session.build([path]), files, outDir, edit.name);
    }
  }

  /**
   * HG-7: state a watch session keeps beyond one file. A global declared in a module file reaches files that never
   * import it (`CA-02`); a file an import could not find is created, then deleted (`DAR-016`); a program goes from
   * one emitted library to two and back, which moves shared support (`DAR-017`). Each step equals a cold build,
   * with a tsconfig and without.
   */
  interface StateStep {
    name: string;
    write?: Record<string, string>;
    remove?: string[];
    check?: (dart: string) => void;
  }
  async function runStateSteps(label: string, initial: Record<string, string>, inputs: string[], steps: StateStep[], tsconfig: boolean, target?: OutputTarget) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-state-"));
    roots.push(root);
    for (const [name, content] of Object.entries(initial)) writeFileSync(join(root, name), content);
    const files = inputs.map((name) => join(root, name));
    const outDir = join(root, "out");
    let tsConfigFilePath: string | undefined;
    if (tsconfig) {
      tsConfigFilePath = join(root, "tsconfig.json");
      writeFileSync(tsConfigFilePath, JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler" } }));
    }
    const options = { files, outDir, ...(tsConfigFilePath ? { tsConfigFilePath } : {}), ...(target ? { target } : {}) };
    const session = new WatchSession(options);
    const equivalent = async (build: WatchBuild, step: string) => {
      const fresh = await new Transpiler(options).render();
      const freshProgram = (await new Transpiler(options).analyzeProgram()).program;
      const dart = (map: Map<string, { content: string }>) =>
        Object.fromEntries([...map].map(([path, file]) => [path, file.content]).sort());
      const where = `${label}${tsconfig ? " (tsconfig)" : ""}: ${step}`;
      expect(dart(build.files), `${where}: Dart output`).toEqual(dart(fresh.files));
      expect(canonical(build.program.symbols), `${where}: linked IR`).toBe(canonical(freshProgram.symbols));
      expect(canonical(reportView(build.analysis.link)), `${where}: link report`).toBe(
        canonical(reportView(fresh.analysis.link)),
      );
      expect(build.analysis.generation, `${where}: generation diagnostics`).toEqual(fresh.analysis.generation);
    };
    await equivalent(await session.build(), "initial build");
    for (const step of steps) {
      for (const [name, content] of Object.entries(step.write ?? {})) writeFileSync(join(root, name), content);
      for (const name of step.remove ?? []) unlinkSync(join(root, name));
      const changed = [...Object.keys(step.write ?? {}), ...(step.remove ?? [])].map((name) => join(root, name));
      const build = await session.build(changed);
      await equivalent(build, step.name);
      step.check?.([...build.files.values()].map((file) => file.content).join("\n"));
    }
  }

  const GLOBAL = (body: string) => `export {};\ndeclare global {\n  interface Gfoo {\n${body}\n  }\n}\n`;
  const STATE_SCENARIOS: [string, Record<string, string>, string[], StateStep[]][] = [
    [
      "a module's global moves, is removed and comes back (CA-02)",
      { "a.d.ts": GLOBAL("    x: number;"), "b.d.ts": "export declare const g: Gfoo;\n", "c.d.ts": "export {};\n" },
      ["a.d.ts", "b.d.ts", "c.d.ts"],
      [
        { name: "moved to c", write: { "a.d.ts": "export {};\n", "c.d.ts": GLOBAL("    x: number;") } },
        { name: "removed", write: { "c.d.ts": "export {};\n" }, check: (dart) => expect(dart).toContain("typedef Gfoo = dynamic;") },
        { name: "back with another member", write: { "c.d.ts": GLOBAL("    y: string;") }, check: (dart) => expect(dart).toContain("import 'c.dart' show Gfoo;") },
        { name: "augmented from a second module", write: { "a.d.ts": GLOBAL("    z: boolean;") } },
      ],
    ],
    [
      "a missing import is created, used, and deleted (DAR-016)",
      { "a.d.ts": 'import { B } from "./b";\nexport declare const b: B;\n' },
      ["a.d.ts"],
      [
        { name: "b created", write: { "b.d.ts": "export interface B {\n  x: number;\n}\n" }, check: (dart) => expect(dart).toContain("import 'b.dart' show B;") },
        { name: "a edited", write: { "a.d.ts": 'import { B } from "./b";\nexport declare const b: B;\nexport declare const c: number;\n' } },
        { name: "b edited", write: { "b.d.ts": "export interface B {\n  x: string;\n}\n" } },
        { name: "b deleted", remove: ["b.d.ts"], check: (dart) => expect(dart).not.toContain("b.dart") },
        { name: "a edited after the deletion", write: { "a.d.ts": 'import { B } from "./b";\nexport declare const b: B;\n' } },
        { name: "b created again", write: { "b.d.ts": "export interface B {\n  y: number;\n}\n" } },
      ],
    ],
    [
      "one emitted library becomes two and back (DAR-017)",
      { "a.d.ts": "export declare const a: Promise<number>;\n", "b.d.ts": "export {};\n" },
      ["a.d.ts", "b.d.ts"],
      [
        {
          name: "b gets its first declaration",
          write: { "b.d.ts": "export declare function save(p: Promise<number>): void;\n" },
          check: (dart) => expect(dart).toContain("import 'dart_bindgen_support.dart' show Promise;"),
        },
        { name: "b is empty again", write: { "b.d.ts": "export {};\n" }, check: (dart) => expect(dart).not.toContain("dart_bindgen_support") },
      ],
    ],
    [
      "barrel and star re-exports propagate upstream surface edits (D-16)",
      {
        "leaf.d.ts": "export enum Mode { A = 1 }\n",
        "barrel.d.ts": 'export { Mode } from "./leaf";\n',
        "aliased.d.ts": 'import { Mode as Shade } from "./leaf";\nexport { Shade };\n',
        "star.d.ts": 'export * from "./leaf";\n',
        "use_barrel.d.ts": 'import { Mode } from "./barrel";\nexport declare function f(m: Mode): void;\n',
        "use_aliased.d.ts": 'import { Shade } from "./aliased";\nexport declare function h(s: Shade): void;\n',
        "use_star.d.ts": 'import { Mode } from "./star";\nexport declare function g(m: Mode): void;\n',
      },
      ["leaf.d.ts", "barrel.d.ts", "aliased.d.ts", "star.d.ts", "use_barrel.d.ts", "use_aliased.d.ts", "use_star.d.ts"],
      [
        {
          name: "enum switches from numeric to string through named, aliased and star barrels",
          write: { "leaf.d.ts": 'export enum Mode { A = "a" }\n' },
          check: (dart) => {
            expect(dart).toContain("external void f(String m);");
            expect(dart).toContain("external void g(String m);");
            expect(dart).toContain("external void h(String s);");
          },
        },
        {
          name: "enum switches back to numeric",
          write: { "leaf.d.ts": "export enum Mode { A = 1 }\n" },
          check: (dart) => {
            expect(dart).toContain("external void f(num m);");
            expect(dart).toContain("external void g(num m);");
            expect(dart).toContain("external void h(num s);");
          },
        },
      ],
    ],
  ];

  test.each(
    STATE_SCENARIOS.flatMap(([label, ...rest]) => [false, true].map((tsconfig) => [label, tsconfig, ...rest] as const)),
  )(
    "watch state: %s (tsconfig: %s)",
    async (label, tsconfig, initial, inputs, steps) => {
      // The steps' checks spell package:js output (`typedef Gfoo = dynamic;`,
      // the support library's Promise), so the scenarios name it explicitly.
      await runStateSteps(label, initial, inputs, steps, tsconfig, "package:js");
    },
    timeout(60_000),
  );

  test("Leaflet edit sequence", async () => {
    await runCorpus("def_files/leaflet", ["leaflet.d.ts", "geojson.d.ts"], [
      { name: "inheritance: member on the Layer base class", file: "leaflet.d.ts", apply: replace("export class Layer extends Evented {", "export class Layer extends Evented {\n    benchmarkMember?: number;") },
      { name: "merging: reopen LatLngLiteral", file: "leaflet.d.ts", apply: (text) => `${text}\nexport interface LatLngLiteral {\n    extra?: number;\n}\n` },
      { name: "overloads: delete the first latLng overload", file: "leaflet.d.ts", apply: replace("export function latLng(latitude: number, longitude: number, altitude?: number): LatLng;\n", "") },
      { name: "typeof: add a const and a typeof use", file: "leaflet.d.ts", apply: (text) => `${text}\nexport const ZOOM: 3;\nexport function zoom(): typeof ZOOM;\n` },
      { name: "typeof: change the const", file: "leaflet.d.ts", apply: replace("export const ZOOM: 3;", 'export const ZOOM: "far";') },
      { name: "inheritance across files: GeoJsonObject member", file: "geojson.d.ts", apply: replace("export interface GeoJsonObject {", "export interface GeoJsonObject {\n    extra?: string;") },
    ]);
  }, timeout(180_000));

  test("dart:js_interop 2-hop alias and barrel re-export edits (D-16, D-34)", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-jsi-alias-"));
    roots.push(root);
    const write = (name: string, content: string) => writeFileSync(join(root, name), content);
    write("a.d.ts", "export interface Foo { x: number; }\nexport type Id = string;\n");
    write("mid.d.ts", 'import { Id } from "./a";\nexport type Alias = Id;\n');
    write("barrel.d.ts", 'export { Id } from "./a";\n');
    write(
      "use.d.ts",
      'import { Alias } from "./mid";\nimport { Id } from "./barrel";\nexport declare function list(x?: Alias): Array<Alias>;\nexport declare function fromBarrel(y?: Id): Array<Id>;\n',
    );
    const files = ["a.d.ts", "mid.d.ts", "barrel.d.ts", "use.d.ts"].map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir, target: "js_interop" });

    await expectEquivalent(await session.build(), files, outDir, "initial build", undefined, "js_interop");
    write("a.d.ts", "export interface Foo { x: number; }\nexport type Id = Foo;\n");
    await expectEquivalent(await session.build([join(root, "a.d.ts")]), files, outDir, "primitive alias -> object", undefined, "js_interop");
    write("a.d.ts", "export interface Foo { x: number; }\nexport type Id = string | null;\n");
    await expectEquivalent(await session.build([join(root, "a.d.ts")]), files, outDir, "object alias -> nullable primitive", undefined, "js_interop");
  }, timeout(60_000));

  /**
   * I-09: a symlinked input is read once, so a watch session over it behaves
   * exactly like one over plain paths — every rebuild equals a cold build
   * (D-16). Skipped with a reason where the platform cannot create symlinks.
   */
  const symlinkReason = (() => {
    const probe = mkdtempSync(join(realpathSync(tmpdir()), "dartify-differential-symlink-probe-"));
    roots.push(probe);
    try {
      mkdirSync(join(probe, "target"), { recursive: true });
      symlinkSync(join(probe, "target"), join(probe, "link"));
      return undefined;
    } catch (error) {
      return `the platform cannot create symlinks: ${(error as Error).message}`;
    }
  })();
  test.skipIf(symlinkReason !== undefined)(
    `symlinked inputs: watch equals a cold build after every edit${symlinkReason ? ` (skipped: ${symlinkReason})` : ""}`,
    async () => {
      const root = mkdtempSync(join(realpathSync(tmpdir()), "dartify-differential-symlink-"));
      roots.push(root);
      mkdirSync(join(root, "real"), { recursive: true });
      cpSync(FIXTURE, join(root, "real"), { recursive: true });
      symlinkSync(join(root, "real"), join(root, "link"));
      const files = INPUTS.map((name) => join(root, "link", name));
      const outDir = join(root, "out");
      const session = new WatchSession({ files, outDir });

      await expectEquivalent(await session.build(), files, outDir, "symlinked initial build");
      // A contiguous prefix of the scripted edits, applied through the link.
      for (const edit of EDITS.slice(0, 6)) {
        const path = join(root, "link", edit.file);
        expect(existsSync(path), edit.name).toBe(true);
        writeFileSync(path, edit.apply(readFileSync(path, "utf8")));
        const build = await session.build([path]);
        await expectEquivalent(build, files, outDir, `symlinked: ${edit.name}`);
      }
    },
    timeout(120_000),
  );

  /**
   * I-09's shape in watch mode: the input references a sibling, the sibling
   * references it back, and the input is given through a symlink. Before the
   * fix the file was read under both spellings, so an edit refreshed one
   * copy and left the other stale; every rebuild must still equal a cold
   * build (D-16).
   */
  test.skipIf(symlinkReason !== undefined)(
    `a symlinked reference pair: watch equals a cold build after an edit${symlinkReason ? ` (skipped: ${symlinkReason})` : ""}`,
    async () => {
      const root = mkdtempSync(join(realpathSync(tmpdir()), "dartify-differential-symlink-pair-"));
      roots.push(root);
      mkdirSync(join(root, "real"), { recursive: true });
      writeFileSync(
        join(root, "real/main.d.ts"),
        `/// <reference types="./dep" />

declare namespace App {
  interface Image {
    setSize(width: number): void;
    bounds: { left: number };
  }
}
`,
      );
      writeFileSync(
        join(root, "real/dep.d.ts"),
        `/// <reference types="./main" />

declare namespace AppDep {
  interface Marker {
    tag: string;
  }
}
`,
      );
      symlinkSync(join(root, "real"), join(root, "link"));
      const files = [join(root, "link/main.d.ts")];
      const outDir = join(root, "out");
      const session = new WatchSession({ files, outDir });

      await expectEquivalent(await session.build(), files, outDir, "reference-pair initial build");
      const path = files[0];
      writeFileSync(
        path,
        readFileSync(path, "utf8").replace("    setSize(width: number): void;\n", "    setSize(width: number): void;\n    extra: number;\n"),
      );
      const build = await session.build([path]);
      await expectEquivalent(build, files, outDir, "reference-pair member added");
      // One read of the file: the member is declared once, not doubled.
      const dart = [...build.files.values()].map((file) => file.content).join("\n");
      expect(dart.match(/setSize\(/g)).toHaveLength(1);
    },
    timeout(120_000),
  );

  /**
   * I-11: every way a file leaves or joins the program (P6). Each scenario is
   * a watch session whose edits delete a dependency, drop a reference, rename
   * a file, create one or delete an input; every rebuild is compared with a
   * cold build of the same files — every Dart output byte for byte, the
   * resolution report, the linked IR, the link report and the export graph
   * (D-16). A dependency that leaves must leave the session's file set, as a
   * cold build of the same files never sees it; a reference removed while its
   * file stays must drop the file from the program.
   */
  interface LeaveJoinStep {
    name: string;
    /** Files or directories created or replaced before the rebuild, root-relative. */
    write?: Record<string, string>;
    /** Files or directories deleted before the rebuild, root-relative; a link is removed, not its target. */
    remove?: string[];
    /** Symbolic links made before the rebuild (after `remove`): link to target, both root-relative. */
    link?: Record<string, string>;
    /** The changed paths a watcher would report, root-relative. */
    changed: string[];
    /** The inputs a cold build of the same disk state is given; defaults to the scenario's. */
    inputs?: string[];
    check?: (dart: string, build: WatchBuild) => void;
  }

  async function runLeaveJoin(
    label: string,
    initial: Record<string, string>,
    inputs: string[],
    steps: LeaveJoinStep[],
    setup?: (root: string) => void,
  ) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-leave-join-"));
    roots.push(root);
    setup?.(root);
    for (const [name, content] of Object.entries(initial)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
    const files = inputs.map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir });
    await expectEquivalent(await session.build(), files, outDir, `${label}: initial build`, undefined, undefined, true);
    for (const step of steps) {
      for (const [name, content] of Object.entries(step.write ?? {})) {
        mkdirSync(dirname(join(root, name)), { recursive: true });
        writeFileSync(join(root, name), content);
      }
      for (const name of step.remove ?? []) rmSync(join(root, name), { recursive: true, force: true });
      for (const [name, target] of Object.entries(step.link ?? {})) symlinkSync(join(root, target), join(root, name));
      const build = await session.build(step.changed.map((name) => join(root, name)));
      const coldFiles = (step.inputs ?? inputs).map((name) => join(root, name));
      await expectEquivalent(build, coldFiles, outDir, `${label}: ${step.name}`, undefined, undefined, true);
      step.check?.([...build.files.values()].map((file) => file.content).join("\n"), build);
    }
  }

  const DEP_MODULE = "export interface Marker {\n  tag: string;\n}\n";
  const DEP_NAMESPACE = "declare namespace AppDep {\n  interface Marker {\n    tag: string;\n  }\n}\n";

  /**
   * I-11's deletion forms. Before the fix, a dependency that was not an input
   * had no canonical identity cached when it was deleted — a file system
   * cannot realpath a path that no longer exists — so the session looked the
   * project up with a spelling it did not know, never removed the file, and
   * the long-lived program kept reaching it through the resolution it cached
   * while the file was there: its library stayed in the output and the file
   * set while a cold build of the same files wrote only the rest.
   */
  test("a dependency reached by import leaves the program when it is deleted", async () => {
    await runLeaveJoin(
      "delete-import",
      {
        "dep.d.ts": DEP_MODULE,
        "main.d.ts": `import { Marker } from "./dep";\nexport declare function use(m: Marker): Marker;\n`,
      },
      ["main.d.ts"],
      [{ name: "dep deleted", remove: ["dep.d.ts"], changed: ["dep.d.ts"] }],
    );
  }, timeout(60_000));

  test("a dependency reached by export … from leaves the program when it is deleted", async () => {
    await runLeaveJoin(
      "delete-export",
      {
        "dep.d.ts": DEP_MODULE,
        "main.d.ts": `export { Marker } from "./dep";\nexport declare function note(): string;\n`,
      },
      ["main.d.ts"],
      [{ name: "dep deleted", remove: ["dep.d.ts"], changed: ["dep.d.ts"] }],
    );
  }, timeout(60_000));

  test("a dependency reached by an import(\"…\") type leaves the program when it is deleted", async () => {
    await runLeaveJoin(
      "delete-import-type",
      {
        "dep.d.ts": DEP_MODULE,
        "main.d.ts": `export declare function use(m: import("./dep").Marker): import("./dep").Marker;\n`,
      },
      ["main.d.ts"],
      [{ name: "dep deleted", remove: ["dep.d.ts"], changed: ["dep.d.ts"] }],
    );
  }, timeout(60_000));

  test("a dependency reached by a top-level import x = require() leaves the program when it is deleted", async () => {
    await runLeaveJoin(
      "delete-import-equals",
      {
        "dep.d.ts": DEP_NAMESPACE,
        "main.d.ts": `import x = require("./dep");\nexport declare function use(m: AppDep.Marker): AppDep.Marker;\n`,
      },
      ["main.d.ts"],
      [{ name: "dep deleted", remove: ["dep.d.ts"], changed: ["dep.d.ts"] }],
    );
  }, timeout(60_000));

  /**
   * The I-11 row's related gap: the `sourceFile.imports` list the pruning
   * walks omits a nested `import x = require()`. The compiler itself never
   * adds a file reached only through such a specifier (its own file-adding
   * pass walks the same list), so neither build has the file: the edit pins
   * that equality, and the report names the specifier unresolved either way.
   */
  test("a nested import x = require() in declare module never joins the program", async () => {
    await runLeaveJoin(
      "nested-import-equals",
      {
        "dep.d.ts": DEP_NAMESPACE,
        "main.d.ts": `declare module "m" {\n  import x = require("./dep");\n  export = x;\n}\n`,
      },
      ["main.d.ts"],
      [{ name: "dep deleted", remove: ["dep.d.ts"], changed: ["dep.d.ts"] }],
    );
  }, timeout(60_000));

  test("a dependency reached by a /// <reference path> leaves the program when it is deleted", async () => {
    await runLeaveJoin(
      "delete-reference-path",
      {
        "dep.d.ts": DEP_NAMESPACE,
        "main.d.ts": `/// <reference path="./dep.d.ts" />\nexport declare function use(m: AppDep.Marker): AppDep.Marker;\n`,
      },
      ["main.d.ts"],
      [{ name: "dep deleted", remove: ["dep.d.ts"], changed: ["dep.d.ts"] }],
    );
  }, timeout(60_000));

  /** The I-11 case itself: the directive form the issue was found through. */
  test("a dependency reached by a relative /// <reference types> leaves the program when it is deleted", async () => {
    await runLeaveJoin(
      "delete-reference-types",
      {
        "dep.d.ts": DEP_NAMESPACE,
        "main.d.ts": `/// <reference types="./dep" />\nexport declare function use(m: AppDep.Marker): AppDep.Marker;\n`,
      },
      ["main.d.ts"],
      [{ name: "dep deleted", remove: ["dep.d.ts"], changed: ["dep.d.ts"] }],
    );
  }, timeout(60_000));

  test("a package dependency reached by /// <reference types> leaves the program when it is deleted", async () => {
    await runLeaveJoin(
      "delete-reference-types-package",
      {
        "node_modules/pkg/package.json": JSON.stringify({ name: "pkg", version: "1.0.0", types: "index.d.ts" }),
        "node_modules/pkg/index.d.ts": DEP_NAMESPACE,
        "main.d.ts": `/// <reference types="pkg" />\nexport declare function use(m: AppDep.Marker): AppDep.Marker;\n`,
      },
      ["main.d.ts"],
      [
        {
          name: "the package deleted",
          remove: ["node_modules/pkg"],
          changed: ["node_modules/pkg/index.d.ts"],
        },
      ],
    );
  }, timeout(60_000));

  /**
   * A reference removed by an edit while its file stays: the file must leave
   * the program, as a cold build of the edited file never reaches it.
   */
  test("a reference removed by an edit while its file stays drops the file from the program", async () => {
    await runLeaveJoin(
      "edit-remove-reference",
      {
        "dep.d.ts": DEP_NAMESPACE,
        "main.d.ts": `/// <reference types="./dep" />\n/// <reference path="./dep.d.ts" />\nimport x = require("./dep");\nexport declare function use(m: AppDep.Marker): AppDep.Marker;\n`,
      },
      ["main.d.ts"],
      [
        {
          name: "the references removed, dep still on disk",
          write: {
            "main.d.ts": `export declare function use(m: AppDep.Marker): AppDep.Marker;\n`,
          },
          changed: ["main.d.ts"],
        },
      ],
    );
  }, timeout(60_000));

  test("a renamed file leaves its old identity and joins under the new one", async () => {
    await runLeaveJoin(
      "rename-dep",
      {
        "dep.d.ts": DEP_NAMESPACE,
        "main.d.ts": `/// <reference types="./dep" />\nexport declare function use(m: AppDep.Marker): AppDep.Marker;\n`,
      },
      ["main.d.ts"],
      [
        {
          name: "dep renamed to dep2, the reference updated",
          write: { "dep2.d.ts": DEP_NAMESPACE, "main.d.ts": `/// <reference types="./dep2" />\nexport declare function use(m: AppDep.Marker): AppDep.Marker;\n` },
          remove: ["dep.d.ts"],
          changed: ["dep.d.ts", "dep2.d.ts", "main.d.ts"],
        },
      ],
    );
  }, timeout(60_000));

  test("a file that appears makes the pending reference resolve (DAR-016)", async () => {
    await runLeaveJoin(
      "appear-resolves",
      { "main.d.ts": `import { Marker } from "./dep";\nexport declare function use(m: Marker): Marker;\n` },
      ["main.d.ts"],
      [{ name: "dep appears", write: { "dep.d.ts": DEP_MODULE }, changed: ["dep.d.ts"] }],
    );
  }, timeout(60_000));

  test("an input is deleted", async () => {
    await runLeaveJoin(
      "delete-input",
      { "a.d.ts": "export declare function fa(): number;\n", "b.d.ts": "export declare function fb(): string;\n" },
      ["a.d.ts", "b.d.ts"],
      [{ name: "a deleted", remove: ["a.d.ts"], changed: ["a.d.ts"], inputs: ["b.d.ts"] }],
    );
  }, timeout(60_000));

  /**
   * D-51's shape in the deletion case: the inputs are spelled through a
   * symlinked directory, so a deleted file's given spelling is not the
   * canonical identity the project knows it by. Before the fix the session
   * could not resolve that identity once the file was gone (I-11).
   */
  test.skipIf(symlinkReason !== undefined)(
    `a dependency under a symlinked spelling leaves the program when it is deleted${symlinkReason ? ` (skipped: ${symlinkReason})` : ""}`,
    async () => {
      await runLeaveJoin(
        "symlinked-delete",
        {
          "real/dep.d.ts": DEP_NAMESPACE,
          "real/main.d.ts": `/// <reference types="./dep" />\nexport declare function use(m: AppDep.Marker): AppDep.Marker;\n`,
        },
        ["link/main.d.ts"],
        [{ name: "dep deleted through the link", remove: ["link/dep.d.ts"], changed: ["link/dep.d.ts"] }],
        (root) => {
          mkdirSync(join(root, "real"), { recursive: true });
          symlinkSync(join(root, "real"), join(root, "link"));
        },
      );
    },
    timeout(60_000),
  );

  /**
   * I-04 (D-53): a declaration written with an initializer takes its type
   * from the checker, which reads the file that declares the enum. Editing
   * that file must move the dependent's output, not only equal a cold build.
   */
  test("an initializer's checker type follows the file it comes from (I-04, D-53)", async () => {
    await runLeaveJoin(
      "inferred-type",
      {
        "kind.d.ts": "export enum Kind {\n  A,\n  B,\n}\n",
        "user.d.ts": `import { Kind } from "./kind";\nexport declare const mode = Kind.A;\n`,
      },
      ["kind.d.ts", "user.d.ts"],
      [
        {
          name: "the enum becomes a string enum",
          write: { "kind.d.ts": `export enum Kind {\n  A = "a",\n  B = "b",\n}\n` },
          changed: ["kind.d.ts"],
          check: (dart) => expect(dart).toContain("String get mode"),
        },
        {
          name: "the enum is numeric again, with a member added",
          write: { "kind.d.ts": "export enum Kind {\n  A,\n  B,\n  C,\n}\n" },
          changed: ["kind.d.ts"],
          check: (dart) => expect(dart).toContain("num get mode"),
        },
      ],
    );
  }, timeout(60_000));

  /**
   * HG-9: a barrel spells the names the declaring library writes, so an edit
   * that only renames an overload there moves every kind of barrel of it.
   */
  test("barrels follow the overload names of the library they re-export (RC2-002, RC2-003)", async () => {
    const overloads = (first: string, second: string) =>
      `export declare function on(e: ${first}): void;\nexport declare function on(e: ${second}): void;\n`;
    await runLeaveJoin(
      "overload-names",
      {
        "a.d.ts": overloads('"click"', '"hover"'),
        "b.d.ts": overloads('"click"', '"leave"'),
        "named.d.ts": 'export { on } from "./a";\n',
        "renamed.d.ts": 'export { on as listen } from "./a";\n',
        "assigned.d.ts": 'import { on } from "./a";\nexport default on;\n',
        "explicit.d.ts": 'export * from "./b";\nexport { on } from "./a";\n',
      },
      ["a.d.ts", "b.d.ts", "named.d.ts", "renamed.d.ts", "assigned.d.ts", "explicit.d.ts"],
      [
        {
          name: "a literal changes",
          write: { "a.d.ts": overloads('"click"', '"drag"') },
          changed: ["a.d.ts"],
          check: (dart) => {
            expect(dart.match(/show on_click, on_drag;/g)).toHaveLength(3);
            expect(dart).toContain("external void listen_drag(");
          },
        },
        {
          name: "the literals go",
          write: { "a.d.ts": overloads("number", "string") },
          changed: ["a.d.ts"],
          check: (dart) => expect(dart.match(/show on_1, on_2;/g)).toHaveLength(3),
        },
        {
          name: "a class with a static bound beside it takes the name",
          write: {
            "a.d.ts": "declare class Base {\n  id(): void;\n}\nexport declare class on extends Base {\n  static id(): void;\n}\n",
          },
          changed: ["a.d.ts"],
          check: (dart) => expect(dart.match(/show on, on_id;/g)).toHaveLength(3),
        },
      ],
    );
  }, timeout(60_000));

  /** RC2-007: whether two halves merge depends on an alias of their own file, never on one a rebuild may not see. */
  test("a merge that compares an alias follows edits of it, in its own file and in another", async () => {
    const box = "export declare class Box {\n  a: Text;\n}\nexport interface Box {\n  a: string;\n}\n";
    await runLeaveJoin(
      "merge-alias",
      {
        "own.d.ts": `type Text = string;\n${box}`,
        "alias.d.ts": "export type Text = string;\n",
        "other.d.ts": `import { Text } from "./alias";\n${box}`,
      },
      ["own.d.ts", "alias.d.ts", "other.d.ts"],
      [
        { name: "the own alias changes", write: { "own.d.ts": `type Text = number;\n${box}` }, changed: ["own.d.ts"] },
        { name: "the imported alias changes", write: { "alias.d.ts": "export type Text = number;\n" }, changed: ["alias.d.ts"] },
        { name: "both are back", write: { "own.d.ts": `type Text = string;\n${box}`, "alias.d.ts": "export type Text = string;\n" }, changed: ["own.d.ts", "alias.d.ts"] },
      ],
    );
  }, timeout(60_000));

  /**
   * D-53 in watch mode: a type taken from an initializer (or `typeof`, or a
   * computed enum value) is the checker's answer about *other* declarations,
   * so it can move while the statement's own text does not. One edit per way
   * of reading, each with a chain where there is one.
   */
  const READS: { name: string; reader: string; says: [before: string, after: string] }[] = [
    { name: "a property", reader: "export declare class Box { readonly x = V; }", says: ["num get x", "String get x"] },
    { name: "a variable", reader: "export declare const x = V;", says: ["num get x", "String get x"] },
    { name: "a chain of variables", reader: "export declare const w = V;\nexport declare const y = w;\nexport declare const x = y;", says: ["num get x", "String get x"] },
    { name: "a parameter", reader: "export declare function f(x = V): void;", says: ["num? x", "String? x"] },
    { name: "a constructor parameter", reader: "export declare class Box { constructor(x = V); }", says: ["num? x", "String? x"] },
    { name: "an enum member", reader: "export declare enum E { A = V }\nexport declare const x = E.A;", says: ["static num get A", "static String get A"] },
    { name: "typeof", reader: "export declare const x: typeof V;", says: ["num get x", "String get x"] },
  ];
  test.each(READS)("the type read by $name follows the value in the same file (D-53)", async ({ name, reader, says }) => {
    await runLeaveJoin(
      `same-file ${name}`,
      { "a.d.ts": `export declare const V = 1;\n${reader}\n` },
      ["a.d.ts"],
      [
        {
          name: "the value becomes a string",
          write: { "a.d.ts": `export declare const V = "hello";\n${reader}\n` },
          changed: ["a.d.ts"],
          check: (dart) => expect(dart).toContain(says[1]),
        },
        {
          name: "and a number again",
          write: { "a.d.ts": `export declare const V = 1;\n${reader}\n` },
          changed: ["a.d.ts"],
          check: (dart) => expect(dart).toContain(says[0]),
        },
      ],
    );
  }, timeout(60_000));

  /** What a value's type can hang on besides another value: each of these statements is not value-like. */
  const SOURCES: { name: string; source: (type: string) => string; reader: string }[] = [
    { name: "a function's return type", source: (t) => `export declare function g(): ${t};`, reader: "export declare const x = g();" },
    { name: "an interface's member", source: (t) => `export interface I { p: ${t} }\nexport declare const i: I;`, reader: "export declare const x = i.p;" },
    { name: "a type alias", source: (t) => `export type T = ${t};\nexport declare const i: T;`, reader: "export declare const x = i;" },
  ];
  test.each(SOURCES)("an initializer's type follows $name (D-53)", async ({ name, source, reader }) => {
    await runLeaveJoin(
      `source ${name}`,
      { "a.d.ts": `${source("number")}\n${reader}\n` },
      ["a.d.ts"],
      [
        {
          name: "the type becomes string",
          write: { "a.d.ts": `${source("string")}\n${reader}\n` },
          changed: ["a.d.ts"],
          check: (dart) => expect(dart).toContain("String get x"),
        },
      ],
    );
  }, timeout(60_000));

  test("an intersection the checker reduces to never follows the alias it names", async () => {
    const source = (a: string) => `export type A = ${a};\nexport declare function f(x: A & number): void;\n`;
    await runLeaveJoin("intersection", { "a.d.ts": source("string") }, ["a.d.ts"], [
      { name: "the intersection can now be inhabited", write: { "a.d.ts": source("number") }, changed: ["a.d.ts"] },
      { name: "and is never again", write: { "a.d.ts": source("string") }, changed: ["a.d.ts"] },
    ]);
  }, timeout(60_000));

  test("an import that changes its source rebinds the statements that use the name", async () => {
    const source = (from: string) => `import { T } from "./${from}";\nexport declare function f(x: T): void;\n`;
    await runLeaveJoin(
      "import-retarget",
      {
        "a.d.ts": source("b"),
        "b.d.ts": "export interface T { b: string }\n",
        "c.d.ts": "export interface T { c: string }\n",
      },
      ["a.d.ts", "b.d.ts", "c.d.ts"],
      [{ name: "T now comes from c", write: { "a.d.ts": source("c") }, changed: ["a.d.ts"] }],
    );
  }, timeout(60_000));

  /** Across files the value's file need not change anything an importer names (D-16, D-53). */
  test("an initializer's type follows a class member two imports away", async () => {
    const leaf = (type: string) => `export declare class K { p: ${type}; }\n`;
    await runLeaveJoin(
      "two-hop",
      {
        "c.d.ts": leaf("number"),
        "b.d.ts": `import { K } from "./c";\nexport declare const k: K;\n`,
        "a.d.ts": `import { k } from "./b";\nexport declare const x = k.p;\n`,
      },
      ["a.d.ts", "b.d.ts", "c.d.ts"],
      [
        {
          name: "the member becomes a string",
          write: { "c.d.ts": leaf("string") },
          changed: ["c.d.ts"],
          check: (dart) => expect(dart).toContain("String get x"),
        },
      ],
    );
  }, timeout(60_000));

  test("an initializer's type follows a module augmentation it does not import", async () => {
    const augmentation = (type: string) =>
      `import "./b";\ndeclare module "./b" {\n  interface I { p: ${type} }\n}\n`;
    await runLeaveJoin(
      "augmentation",
      {
        "b.d.ts": "export interface I { q: boolean }\nexport declare const i: I;\n",
        "aug.d.ts": augmentation("number"),
        "a.d.ts": `import { i } from "./b";\nexport declare const x = i.p;\n`,
      },
      ["a.d.ts", "aug.d.ts", "b.d.ts"],
      [
        {
          name: "the augmented member becomes a string",
          write: { "aug.d.ts": augmentation("string") },
          changed: ["aug.d.ts"],
          check: (dart) => expect(dart).toContain("String get x"),
        },
      ],
    );
  }, timeout(60_000));

  test("an importer edited in the same batch as the value it reads is not replayed", async () => {
    const value = (v: string) => `export declare const V = ${v};\n`;
    const reader = (extra: string) => `import { V } from "./b";\nexport declare const x = V;\nexport declare const y: typeof V;\n${extra}`;
    await runLeaveJoin(
      "same-batch",
      { "a.d.ts": reader(""), "b.d.ts": value("1") },
      ["a.d.ts", "b.d.ts"],
      [
        {
          name: "both files saved at once",
          write: { "a.d.ts": reader("export declare function z(): void;\n"), "b.d.ts": value('"s"') },
          changed: ["a.d.ts", "b.d.ts"],
          check: (dart) => expect(dart).toContain("String get x"),
        },
      ],
    );
  }, timeout(60_000));

  /**
   * A dependency reached through a symbolic link, as pnpm and linked
   * workspaces install one: removing, repointing or adding the link changes no
   * file the session holds, and a watcher names the link, a path under it, or
   * nothing that exists.
   */
  const LINKED = {
    "store/one/index.d.ts": "export interface Dep { one: number; }\n",
    "store/two/index.d.ts": "export interface Dep { two: string; }\n",
    "proj/main.d.ts": `import { Dep } from "pkg";\nexport declare const d: Dep;\n`,
  };
  const linkPackageOne = (root: string) => {
    mkdirSync(join(root, "proj/node_modules"), { recursive: true });
    mkdirSync(join(root, "store/one"), { recursive: true });
    symlinkSync(join(root, "store/one"), join(root, "proj/node_modules/pkg"));
  };
  const unlinked = (dart: string, build: WatchBuild) => {
    expect(dart).not.toContain("get one");
    expect(build.analysis.resolution.unresolved.map((issue) => issue.specifier)).toEqual(["pkg"]);
    expect(build.files.size).toBe(1);
  };
  test.skipIf(symlinkReason !== undefined).each([
    ["a file under it", ["proj/node_modules/pkg/index.d.ts"]],
    ["the link itself", ["proj/node_modules/pkg"]],
    ["nothing of it", ["proj/main.d.ts"]],
  ])("a linked package removed, reported as %s, leaves as in a cold build", async (name, changed) => {
    await runLeaveJoin(
      `unlink ${name}`,
      LINKED,
      ["proj/main.d.ts"],
      [
        { name: "the link is removed", remove: ["proj/node_modules/pkg"], changed, check: unlinked },
        {
          name: "and made again",
          link: { "proj/node_modules/pkg": "store/one" },
          changed: ["proj/node_modules/pkg"],
          check: (dart) => expect(dart).toContain("get one"),
        },
      ],
      linkPackageOne,
    );
  }, timeout(60_000));

  test.skipIf(symlinkReason !== undefined)("a linked package pointed at another folder is read from there", async () => {
    await runLeaveJoin(
      "repoint",
      LINKED,
      ["proj/main.d.ts"],
      [
        {
          name: "the link now leads to the second package",
          remove: ["proj/node_modules/pkg"],
          link: { "proj/node_modules/pkg": "store/two" },
          changed: ["proj/node_modules/pkg"],
          check: (dart) => expect(dart).toContain("get two"),
        },
      ],
      linkPackageOne,
    );
  }, timeout(60_000));

  /**
   * What a relative import passes on the way: the compiler resolves no link there, so the session looks for them
   * itself. On Linux with Node 22 only `linkPaths()` tells the CLI which directories to watch, so a link it misses is
   * one whose removal nobody sees; the first expectation fails on any system.
   */
  test.skipIf(symlinkReason !== undefined).each([
    ["the package", "proj/vendor/pkg", "./vendor/pkg", undefined],
    ["the folder above it", "proj/vendor", "./vendor/index", undefined],
    ["a link the link leads to", "proj/links/pkg", "./vendor/pkg", "proj/vendor/pkg"],
  ])("a link in a relative import is known, watched for and read again: %s", async (name, link, specifier, through) => {
    const root = mkdtempSync(join(realpathSync(tmpdir()), "dartify-differential-relative-link-"));
    roots.push(root);
    const write = (file: string, text: string) => {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    };
    write("store/one/index.d.ts", LINKED["store/one/index.d.ts"]);
    write("store/two/index.d.ts", LINKED["store/two/index.d.ts"]);
    write("proj/main.d.ts", `import { Dep } from "${specifier}";\nexport declare const d: Dep;\n`);
    const lead = (target: string) => {
      mkdirSync(dirname(join(root, link)), { recursive: true });
      symlinkSync(join(root, target), join(root, link));
    };
    lead("store/one");
    if (through) {
      mkdirSync(dirname(join(root, through)), { recursive: true });
      symlinkSync(join(root, link), join(root, through));
    }
    // The project as it is, and opened through a link of its own.
    symlinkSync(root, `${root}-opened`);
    roots.push(`${root}-opened`);
    for (const opened of [root, `${root}-opened`]) {
      const files = [join(opened, "proj/main.d.ts")];
      const outDir = join(root, "out");
      const session = new WatchSession({ files, outDir });
      const step = async (what: string, changed: string, text: string) => {
        const build = await session.build([join(opened, changed)]);
        await expectEquivalent(build, files, outDir, `${name}, ${what}`);
        expect([...build.files.values()].map((file) => file.content).join("\n"), what).toContain(text);
      };
      await session.build();
      // The session's paths have `/` on Windows too (D-40).
      expect(session.linkPaths()).toContain(toCorePath(join(root, link)));
      if (through) expect(session.linkPaths()).toContain(toCorePath(join(root, through)));
      expect(session.readsThrough(join(opened, link))).toBe(true);
      expect(session.readsThrough(join(opened, "proj/other"))).toBe(false);
      unlinkSync(join(root, link));
      await step("removed", link, "typedef Dep");
      expect(session.readsThrough(join(opened, link))).toBe(true);
      lead("store/one");
      await step("put back", link, "get one");
      write("store/one/index.d.ts", "export interface Dep { edited: number; }\n");
      await step("edited where it is", "store/one/index.d.ts", "get edited");
      write("store/one/index.d.ts", LINKED["store/one/index.d.ts"]);
      unlinkSync(join(root, link));
      lead("store/two");
      await step("leading elsewhere", link, "get two");
      unlinkSync(join(root, link));
      lead("store/one");
    }
  }, timeout(60_000));

  /** Names made up for overloads give way to what other files export (D-65), so a file is rendered again for them. */
  test("an overload's name follows what the libraries beside it export", async () => {
    const overloads = 'export declare function g(e: "x"): void;\nexport declare function g(e: "y"): void;\n';
    const b = (names: string) => `${names.split(" ").map((name) => `export declare function ${name}(): void;`).join("\n")}\n`;
    await runLeaveJoin(
      "made-up names",
      { "a.d.ts": overloads, "b.d.ts": b("other"), "index.d.ts": 'export * from "./a";\nexport * from "./b";\n' },
      ["a.d.ts", "b.d.ts", "index.d.ts"],
      [
        { name: "the literal name is exported", write: { "b.d.ts": b("g_x") }, changed: ["b.d.ts"], check: (dart) => expect(dart).toContain("void g_1(") },
        { name: "and the number too", write: { "b.d.ts": b("g_x g_1") }, changed: ["b.d.ts"], check: (dart) => expect(dart).toContain("void g_1_2(") },
        { name: "neither", write: { "b.d.ts": b("other") }, changed: ["b.d.ts"], check: (dart) => expect(dart).toContain("void g_x(") },
        {
          name: "the barrel lists the name itself",
          write: { "index.d.ts": 'export * from "./b";\nexport { g, g as h } from "./a";\nexport declare function g_y(): void;\nexport declare function h_x(): void;\n' },
          changed: ["index.d.ts"],
          check: (dart) => {
            expect(dart).toContain("export 'a.dart' show g_2, g_x;");
            expect(dart).toContain("void h_1(");
          },
        },
      ],
    );
  }, timeout(60_000));

  /** The same for a value the file does not export, whose name something it stars comes to export (D-65). */
  test("an unexported value's name follows what the file's stars export", async () => {
    const b = (name: string) => `export declare function ${name}(b: string): void;\n`;
    await runLeaveJoin(
      "given-up names",
      { "a.d.ts": 'declare function f(a: number): void;\nexport * from "./b";\n', "b.d.ts": b("other"), "index.d.ts": 'export * from "./a";\n' },
      ["a.d.ts", "b.d.ts", "index.d.ts"],
      [
        { name: "the star exports it", write: { "b.d.ts": b("f") }, changed: ["b.d.ts"], check: (dart) => expect(dart).toContain("void f$private(num a)") },
        { name: "no longer", write: { "b.d.ts": b("other") }, changed: ["b.d.ts"], check: (dart) => expect(dart).toContain("void f(num a)") },
      ],
    );
  }, timeout(60_000));

  test("a private type is the exported one, or gives its name up, as the files say now (D-67)", async () => {
    const b = (members: string, name = "P") => `export interface ${name} { ${members} }\nexport interface Kept { k: number }\n`;
    const a = (members: string) =>
      `type P = { ${members} };\nexport declare class Base { m(p: P): void }\nexport * from "./b";\n`;
    const isFolded = (dart: string) => {
      expect(dart).not.toContain("$private");
      expect(dart).toContain("import 'b.dart' show P;");
    };
    const isPrivate = (dart: string) => expect(dart).toContain("void m(P$private p)");
    await runLeaveJoin(
      "private types",
      { "a.d.ts": a("x: number"), "b.d.ts": b("x: string"), "index.d.ts": 'export * from "./a";\n', "sub.d.ts": 'import { Base } from "./index";\nexport declare class Sub extends Base { m(p: any): void }\n' },
      ["a.d.ts", "b.d.ts", "index.d.ts", "sub.d.ts"],
      [
        { name: "the exported type becomes the same", write: { "b.d.ts": b("x: number") }, changed: ["b.d.ts"], check: isFolded },
        { name: "and another again", write: { "b.d.ts": b("x: number; y: number") }, changed: ["b.d.ts"], check: isPrivate },
        { name: "the private type becomes the same", write: { "a.d.ts": a("y: number; x: number") }, changed: ["a.d.ts"], check: isFolded },
        { name: "the exported name goes", write: { "b.d.ts": b("x: number; y: number", "Q") }, changed: ["b.d.ts"], check: (dart) => expect(dart).toContain("void m(P p)") },
        { name: "and comes back", write: { "b.d.ts": b("x: number; y: number") }, changed: ["b.d.ts"], check: isFolded },
        { name: "the private type changes", write: { "a.d.ts": a("z: number") }, changed: ["a.d.ts"], check: isPrivate },
        { name: "both change", write: { "a.d.ts": a("w: string"), "b.d.ts": b("w: string") }, changed: ["a.d.ts", "b.d.ts"], check: isFolded },
      ],
    );
  }, timeout(60_000));

  test("a name beside a class gives way to an export of a library that has both (D-67)", async () => {
    const b = (name: string) => `export interface ${name} { x: number }\n`;
    await runLeaveJoin(
      "names beside a class",
      { "a.d.ts": "export declare class N { toString(): string }\nexport declare class C extends N { static toString(): string }\n", "b.d.ts": b("Other"), "index.d.ts": 'export * from "./a";\nexport * from "./b";\n' },
      ["a.d.ts", "b.d.ts", "index.d.ts"],
      [
        { name: "the name appears", write: { "b.d.ts": b("C_JS$toString") }, changed: ["b.d.ts"], check: (dart) => expect(dart).toContain("C_JS$toString_2(") },
        { name: "and goes", write: { "b.d.ts": b("Other") }, changed: ["b.d.ts"], check: (dart) => expect(dart).toContain("C_JS$toString(") },
      ],
    );
  }, timeout(60_000));

  // ~15 s of cold three.js compilations: `pnpm test:incremental` and CI.
  test.skipIf(process.env.DARTIFY_INCREMENTAL !== "1")("three.js edit sequence", async () => {
    await runCorpus("def_files/three", ["src/Three.Core.d.ts"], [
      { name: "members: Vector3", file: "src/math/Vector3.d.ts", apply: replace("export class Vector3 {", "export class Vector3 {\n    benchmarkMember: number;") },
      { name: "inheritance: the Object3D root", file: "src/core/Object3D.d.ts", apply: replace("    name: string;\n", "    name: string;\n    benchmarkRootMember?: boolean;\n") },
      { name: "typeof: NearestFilter's literal", file: "src/constants.d.ts", apply: replace("export const NearestFilter: 1003;", "export const NearestFilter: 1004;") },
      { name: "re-exports: drop one from the barrel", file: "src/Three.Core.d.ts", apply: replace('export * from "./animation/AnimationAction.js";\n', "") },
    ]);
  }, timeout(300_000));
});


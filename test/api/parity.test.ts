import { spawnSync } from "child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import { join, relative, resolve } from "path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { generate, type GenerateResult, type OutputTarget } from "../../src/api/index";
import { createNodeFileSystem, toCorePath } from "../../src/api/node";
import { loadConformanceCases } from "../conformance/cases";
import { loadLedger } from "../conformance/run";
import { FIXTURE_SETS, JS_ROOTS } from "../dart/fixtures";
import { scratchDirectory } from "./fixtures";

/**
 * Parity with `dart_bindgen@1.1.1` (API1-9 a): the files the published CLI
 * writes and the files the new code generates are identical, for every corpus,
 * both targets; and the new CLI, built from this tree, prints what 1.1.1 prints.
 *
 * Opt-in: `pnpm test:parity` (about 3 minutes; the three.js corpus alone is
 * most of it). 1.1.1 is the pinned dev dependency `dart_bindgen_1_1_1`.
 */

const ENABLED = process.env.DARTIFY_PARITY === "1";
const OLD_CLI = resolve("node_modules/dart_bindgen_1_1_1/dist/cli.js");
const TARGETS: OutputTarget[] = ["package:js", "js_interop"];

type Run = { status: number | null; stdout: string; stderr: string };
const node = (script: string, args: string[], cwd = resolve(".")): Run => {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf-8", maxBuffer: 256 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
};

/**
 * The one deliberate change to generated Dart since 1.1.1 (D-42): the support
 * library and the fallback library names say dart_bindgen instead of dartify.
 * Applied to 1.1.1's output before comparing, so any other difference fails.
 */
function d42(text: string): string {
  return text.split("dartify_support").join("dart_bindgen_support").split("library dartify_").join("library dart_bindgen_");
}

/** 1.1.1's files with the D-42 names mapped, file names included. */
function mapped(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).map(([path, content]) => [d42(path), d42(content)]));
}

/** Every file under `directory`, by path relative to it. */
function tree(directory: string): Record<string, string> {
  const files: Record<string, string> = {};
  const visit = (current: string) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) visit(path);
      else files[relative(directory, path).split("\\").join("/")] = readFileSync(path, "utf-8");
    }
  };
  try {
    visit(directory);
  } catch {
    /* nothing was written */
  }
  return files;
}

const filesOf = (result: GenerateResult) => Object.fromEntries(result.files.map((file) => [file.path, file.content]));

/**
 * Where output may differ from 1.1.1's: a reviewed allow-list per target, one entry per generated file, with the
 * decision that changed it (`package:js`: D-44, D-48, PJS-5; `dart:js_interop`: D-50, I-08). Only output that did not
 * compile with 1.1.1 may be listed (D-48 rule 11). An unlisted difference fails; so does an entry whose file no
 * longer differs.
 */
interface AllowedDifference {
  set: string;
  path: string;
  cause: string;
}

function allowedDifferences(target: OutputTarget): AllowedDifference[] {
  const text = readFileSync(resolve("test/api/parity-allowlist.json"), "utf-8");
  return (JSON.parse(text) as Record<OutputTarget, AllowedDifference[] | undefined>)[target] ?? [];
}

function differingPaths(actual: Record<string, string>, expected: Record<string, string>): string[] {
  return [...new Set([...Object.keys(actual), ...Object.keys(expected)])].filter((path) => actual[path] !== expected[path]).sort();
}

describe.skipIf(!ENABLED)("the published 1.1.1 is the reference", () => {
  test("is installed", () => {
    const { version } = JSON.parse(readFileSync(resolve("node_modules/dart_bindgen_1_1_1/package.json"), "utf-8"));
    expect(version).toBe("1.1.1");
  });
});

describe.skipIf(!ENABLED)("generated files equal 1.1.1's", () => {
  const scratch = ENABLED ? scratchDirectory("dart-bindgen-parity-") : "";

  for (const [name, files] of Object.entries(FIXTURE_SETS)) {
    for (const target of TARGETS) {
      test(`${name}, ${target}`, () => expectSame(name, files, target), 600_000);
    }
  }

  async function expectSame(name: string, files: string[], target: OutputTarget) {
    const jsRoot = JS_ROOTS[name];
    const out = join(scratch, `${name}-${target}`.replace(/[^\w-]/g, "_"));
    const old = node(OLD_CLI, [...files.flatMap((file) => ["-d", file]), "-o", out, "--target", target, ...(jsRoot ? ["--js-root", jsRoot] : [])]);
    const result = await generate({
      fileSystem: createNodeFileSystem(),
      inputs: files.map((file) => toCorePath(resolve(file))),
      target,
      ...(jsRoot ? { jsRoot } : {}),
    });
    expect(old.status, old.stderr).toBe(0);
    expect(result.ok).toBe(true);
    const expected = mapped(tree(out));
    expect(Object.keys(expected).length).toBeGreaterThan(0);
    const allowed = allowedDifferences(target).filter((entry) => entry.set === name).map((entry) => entry.path).sort();
    if (allowed.length > 0) {
      // The files that differ are exactly the ones listed; the others equal 1.1.1's byte for byte.
      expect(differingPaths(filesOf(result), expected)).toEqual(allowed);
    } else {
      expect(filesOf(result)).toEqual(expected);
    }
    for (const file of result.files) expect(file.content.includes("dartify"), file.path).toBe(false);
  }

  describe("the conformance inputs", () => {
    const ledger = loadLedger();
    const cases = loadConformanceCases();
    test.each(TARGETS)("all %s cases", async (target) => {
      const directory = join(scratch, `conformance-${target.replace(/\W/g, "_")}`);
      mkdirSync(directory, { recursive: true });
      const differing: string[] = [];
      for (const item of cases) {
        const entry = ledger[item.id];
        const source = `${entry?.prelude ? `${entry.prelude}\n` : ""}${item.typescript}`;
        const file = join(directory, `case_${item.id.replace(/[^0-9a-z]+/gi, "_")}.d.ts`);
        writeFileSync(file, source);
        // One input without a destination prints its single library to stdout.
        const old = node(OLD_CLI, [file, "--target", target]);
        const result = await generate({ fileSystem: createNodeFileSystem(), inputs: [toCorePath(file)], target });
        // What the CLI does with one input and no destination: a failed run or
        // several libraries is an error, none is a note, one is printed.
        const outcome =
          !result.ok || result.files.length > 1
            ? { status: 1, stdout: "" }
            : { status: 0, stdout: result.files[0]?.content ?? "" };
        if (old.status !== outcome.status || d42(old.stdout) !== outcome.stdout) differing.push(item.id);
      }
      expect(cases.length).toBeGreaterThanOrEqual(90);
      // The same allow-list as the fixture sets: a case whose output a decision
      // changed is listed under its cause, and an entry whose case no longer
      // differs fails too (I-04 changed the cases a declaration's initializer
      // types, which 1.1.1 left `dynamic`).
      const allowed = allowedDifferences(target)
        .filter((entry) => entry.set === "conformance")
        .map((entry) => entry.path)
        .sort();
      expect(differing.sort()).toEqual(allowed);
    }, 600_000);
  });
});

describe.skipIf(!ENABLED)("the CLI prints and writes what 1.1.1 does", () => {
  let nextCli: string;
  let builtIn = "";
  afterAll(() => rmSync(builtIn, { recursive: true, force: true }));
  const scratch = ENABLED ? scratchDirectory("dart-bindgen-cli-parity-") : "";

  beforeAll(() => {
    // The shipped shape: the bundle tsup builds from this tree, below the
    // repository (git-ignored `output/`) so its dependencies resolve.
    const dist = join(resolve("output"), `parity-cli-${process.pid}`, "dist");
    builtIn = join(dist, "..");
    const build = spawnSync(process.execPath, [resolve("node_modules/tsup/dist/cli-default.js"), "--out-dir", dist], { cwd: resolve("."), encoding: "utf-8" });
    expect(build.status, build.stdout + build.stderr).toBe(0);
    nextCli = join(dist, "cli.js");
  }, 120_000);

  const bad = () => {
    const file = join(scratch, "bad.d.ts");
    writeFileSync(file, "export declare const ok: number;\nexport declare const bad: ;\n");
    return file;
  };
  // The CLI's own prose moved from "dartify" to "dart_bindgen" in the rename (D-38); generated files are compared as they are.
  //
  // On Windows the two CLIs spell the same paths differently: 1.1.1 printed
  // `/`-separated paths out of its core-path layers and native ones elsewhere,
  // while this CLI prints every path natively (I-13). A separator carries no
  // meaning on Windows, so the compared text is normalised to `/` there and
  // only there; on every other platform the text is compared as it is.
  const normalize = (text: string, out: string) => {
    const normalized = text
      .split(out)
      .join("<OUT>")
      .split("dartify")
      .join("dart_bindgen")
      .replace(/Completed in \d+ms/g, "Completed in <ms>")
      .replace(/\d+ ms/g, "<n> ms");
    return process.platform === "win32" ? normalized.split("\\").join("/") : normalized;
  };

  /**
   * Type roots default to `node_modules/@types` upward from the working
   * directory, so an input in a directory that has no `node_modules` above it
   * still finds `/// <reference types>` there, when the run starts in a project
   * that has one. `<scratch>/cwd-types/project` is that directory, and the input
   * lies outside it.
   */
  const cwdProject = () => {
    const project = join(scratch, "cwd-types/project");
    mkdirSync(join(project, "node_modules/@types/cwdonly"), { recursive: true });
    writeFileSync(join(project, "node_modules/@types/cwdonly/index.d.ts"), "declare interface CwdOnlyProbe { n: number }\n");
    mkdirSync(join(scratch, "cwd-types/elsewhere"), { recursive: true });
    writeFileSync(
      join(scratch, "cwd-types/elsewhere/lib.d.ts"),
      '/// <reference types="cwdonly" />\nexport declare const probe: CwdOnlyProbe;\n',
    );
    return project;
  };

  /** A command line, with `OUT` standing for the output directory, the directory it runs in, whether it writes files. */
  const CASES: [string, () => string[], boolean, (() => string) | undefined][] = [
    ["h3 into a directory", () => ["-d", "def_files/h3/h3.d.ts", "-o", "OUT"], true, undefined],
    ["h3 to stdout", () => ["def_files/h3/h3.d.ts"], false, undefined],
    ["h3 to stdout as js_interop", () => ["def_files/h3/h3.d.ts", "--target", "js_interop"], false, undefined],
    ["logs on a multi-file corpus", () => ["-l", "-d", "def_files/leaflet/leaflet.d.ts", "-d", "def_files/leaflet/geojson.d.ts", "-o", "OUT"], true, undefined],
    ["the verbose linker report", () => ["-lv", "-d", "def_files/leaflet/leaflet.d.ts", "-d", "def_files/leaflet/geojson.d.ts", "-o", "OUT", "--target", "js_interop"], true, undefined],
    ["logs to stdout", () => ["-l", "def_files/h3/h3.d.ts"], false, undefined],
    ["backend notes counted without -lv", () => ["-d", "def_files/synthetic/s5_emitter/*.d.ts", "-o", "OUT"], true, undefined],
    ["a base path", () => ["-d", "def_files/synthetic/s5_emitter/*.d.ts", "--base-path", "def_files/synthetic", "-o", "OUT"], true, undefined],
    ["a dry run", () => ["--dry-run", "-d", "def_files/h3/h3.d.ts"], false, undefined],
    ["a js root", () => ["-d", "def_files/three/src/math/Matrix4.d.ts", "-o", "OUT", "--js-root", "THREE"], true, undefined],
    ["a syntax error", () => ["-d", bad(), "-o", "OUT"], true, undefined],
    ["a syntax error with logs", () => ["-l", "-d", bad(), "-o", "OUT"], true, undefined],
    ["a syntax error to stdout", () => [bad()], false, undefined],
    ["a missing input", () => ["-d", "nope.d.ts", "-o", "OUT"], true, undefined],
    ["an input outside the base path", () => ["-d", "def_files/h3/h3.d.ts", "--base-path", "def_files/leaflet", "-o", "OUT"], true, undefined],
    ["a tsconfig", () => ["-d", "def_files/leaflet/leaflet.d.ts", "-p", "def_files/leaflet_project/tsconfig.json", "-o", "OUT"], true, undefined],
    ["a missing tsconfig", () => ["-d", "def_files/h3/h3.d.ts", "-p", "nope/tsconfig.json", "-o", "OUT"], true, undefined],
    ["an unsupported flag", () => ["--generate-html", "def_files/h3/h3.d.ts"], false, undefined],
    [
      "the working directory's type roots",
      () => ["-d", join(scratch, "cwd-types/elsewhere/lib.d.ts"), "-o", "OUT"],
      true,
      cwdProject,
    ],
  ];

  test.each(CASES)("%s", (name, args, writes, cwd) => {
    const slug = name.replace(/\W+/g, "_");
    const outOld = join(scratch, `${slug}-old`);
    const outNew = join(scratch, `${slug}-new`);
    const directory = cwd?.();
    const old = node(OLD_CLI, args().map((arg) => (arg === "OUT" ? outOld : arg)), directory);
    // 1.1.1's default was package:js; the new default is js_interop (D-43). A
    // case that omits --target therefore compares 1.1.1 with no flag against
    // the new CLI given --target package:js: 1.1.1's default is the new code's
    // explicit flag, and `--target package:js` gives the output the old default
    // gave, byte for byte.
    const given = args();
    const nextArgs = given.includes("--target") ? given : [...given, "--target", "package:js"];
    const next = node(nextCli, nextArgs.map((arg) => (arg === "OUT" ? outNew : arg)), directory);
    // Not a vacuous pass: where the type roots decide, 1.1.1 resolves the reference.
    if (cwd) expect(old.stdout).toContain("Module resolution: 0 unresolved references");
    expect({ status: next.status, stdout: normalize(next.stdout, outNew), stderr: normalize(next.stderr, outNew) }).toEqual({
      status: old.status,
      stdout: normalize(old.stdout, outOld),
      stderr: normalize(old.stderr, outOld),
    });
    if (writes) {
      // The same allow-list as the fixture sets and the conformance inputs: a
      // written file a decision changed is listed under its cause (I-04 typed
      // three's constants, which `a js root`'s input reaches), and an entry
      // whose file no longer differs fails too.
      const target = given.includes("--target")
        ? (given[given.indexOf("--target") + 1] as OutputTarget)
        : "package:js";
      const allowed = allowedDifferences(target)
        .filter((entry) => entry.set === `cli_${slug}`)
        .map((entry) => entry.path)
        .sort();
      expect(differingPaths(tree(outNew), mapped(tree(outOld)))).toEqual(allowed);
    }
  }, 300_000);

  /**
   * The new CLI's own default (D-43): running it with no --target writes the
   * same files as running it with --target js_interop — the default is the
   * js_interop backend, not a second code path.
   */
  test("the new CLI with no --target writes what --target js_interop writes", () => {
    const outDefault = join(scratch, "default-no-flag");
    const outExplicit = join(scratch, "explicit-js-interop");
    const inputs = ["-d", "def_files/h3/h3.d.ts"];
    const plain = node(nextCli, [...inputs, "-o", outDefault]);
    const explicit = node(nextCli, [...inputs, "-o", outExplicit, "--target", "js_interop"]);
    expect(plain.status, plain.stderr).toBe(0);
    expect(explicit.status, explicit.stderr).toBe(0);
    const files = tree(outDefault);
    expect(Object.keys(files).length).toBeGreaterThan(0);
    expect(files).toEqual(tree(outExplicit));
  }, 300_000);
});

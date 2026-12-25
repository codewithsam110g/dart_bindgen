import { ChildProcess, spawn, spawnSync } from "child_process";
import { existsSync, symlinkSync } from "fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { build } from "tsup";

/**
 * The CLI as users run it: the bundle, spawned, with its exit code, stdout
 * and stderr asserted. Covers the input boundary (HD-04, HD-13), the link
 * summary, the js_facade_gen invocation shapes (HD-14) and watch-mode
 * reporting.
 */

let bundleDir: string;
let cli: string;
const projects: string[] = [];

beforeAll(async () => {
  // Inside the repository so the bundle resolves its dependencies from node_modules.
  bundleDir = resolve("output", `cli-test-${process.pid}`);
  await build({
    entry: ["src/cli.ts"],
    format: ["esm"],
    target: "node22",
    outDir: bundleDir,
    clean: true,
    silent: true,
    config: false,
  });
  cli = join(bundleDir, "cli.js");
}, 120_000);

afterAll(async () => {
  await rm(bundleDir, { recursive: true, force: true });
  await Promise.all(projects.map((root) => rm(root, { recursive: true, force: true })));
});

async function project(sources: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "dartify-cli-"));
  projects.push(root);
  for (const [name, source] of Object.entries(sources)) {
    await mkdir(dirname(join(root, name)), { recursive: true });
    await writeFile(join(root, name), source);
  }
  return root;
}

interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

function run(cwd: string, ...args: string[]): Run {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8", timeout: 60_000 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const VALID = "export declare const answer: number;\n";
// The audit's minimal trigger: a malformed signature, then a valid declaration.
const TRIGGER = "export declare function broken(x: number: string;\nexport declare const fine: number;\n";

describe("syntax errors fail the run and write nothing", () => {
  test("the trigger exits 1, names path:line:column and the TS code of every failure", async () => {
    const root = await project({ "trigger.d.ts": TRIGGER });
    const result = run(root, "-d", "trigger.d.ts", "-o", "out");
    expect(result.status).toBe(1);
    const failures = result.stderr.split("\n").filter((line) => /^trigger\.d\.ts:\d+:\d+ TS\d{4} /.test(line));
    expect(failures.length).toBeGreaterThan(1);
    expect(failures[0]).toMatch(/^trigger\.d\.ts:1:\d+ TS1005 /);
    expect(result.stderr).toContain("Error: generation failed with");
    expect(result.stdout).not.toContain("Completed");
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("a missing brace fails too", async () => {
    const root = await project({ "broken.d.ts": "export interface Broken { a: string\n" });
    const result = run(root, "-d", "broken.d.ts", "-o", "out");
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/broken\.d\.ts:\d+:\d+ TS1005 '\}' expected\./);
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("one bad file among several: nothing is written for any of them", async () => {
    const root = await project({ "good.d.ts": VALID, "bad.d.ts": TRIGGER });
    const result = run(root, "-d", "good.d.ts", "bad.d.ts", "-o", "out");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("bad.d.ts:1:");
    expect(result.stderr).not.toContain("good.d.ts");
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("type-check errors are not failures: the run succeeds and emits", async () => {
    const root = await project({ "semantic.d.ts": "export declare const a: Missing;\n" });
    // The named degradation is the package:js shape; the target is named so the
    // expectation does not depend on the default (D-43).
    const result = run(root, "-d", "semantic.d.ts", "--target", "package:js", "-o", "out");
    expect(result.status).toBe(0);
    expect(await readFile(join(root, "out", "semantic.dart"), "utf8")).toContain("typedef Missing = dynamic;");
  });
});

describe("explicit inputs are validated before any generation", () => {
  test("a missing file beside a valid one exits 1 naming it, without -l, and writes nothing", async () => {
    const root = await project({ "valid.d.ts": VALID });
    const result = run(root, "-d", "valid.d.ts", "missing.d.ts", "-o", "out");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Input not found: missing.d.ts");
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("a directory named like a declaration file exits 1 naming it", async () => {
    const root = await project({ "valid.d.ts": VALID, "folder.d.ts/keep": "" });
    const result = run(root, "-d", "valid.d.ts", "folder.d.ts", "-o", "out");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Input is a directory, not a declaration file: folder.d.ts");
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("an explicit foo.ts is rejected, not skipped", async () => {
    const root = await project({ "valid.d.ts": VALID, "foo.ts": "export const x = 1;\n" });
    const result = run(root, "-d", "valid.d.ts", "foo.ts", "-o", "out");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Input is not a declaration file");
    expect(result.stderr).toContain("foo.ts");
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("a glob that matches nothing warns by pattern; the run continues if another input exists", async () => {
    const root = await project({ "valid.d.ts": VALID });
    const result = run(root, "-d", "valid.d.ts", "nothing/**/*.d.ts", "-o", "out");
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("Warning: Pattern matched no declaration files");
    expect(result.stderr).toContain("nothing/**/*.d.ts");
    expect(existsSync(join(root, "out", "valid.dart"))).toBe(true);
  });

  test("with nothing left at all it exits 1", async () => {
    const root = await project({});
    const result = run(root, "-d", "nothing/**/*.d.ts", "-o", "out");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("nothing/**/*.d.ts");
  });
});

describe(".d.mts and .d.cts inputs", () => {
  test("a .d.mts alone, from an explicit path and from a glob, emits <stem>.dart", async () => {
    const root = await project({ "mod.d.mts": VALID });
    for (const input of ["mod.d.mts", "*.d.mts"]) {
      const result = run(root, "-d", input, "-o", `out-${input.replace(/\W/g, "")}`);
      expect(result.status, input).toBe(0);
      const dart = await readFile(join(root, `out-${input.replace(/\W/g, "")}`, "mod.dart"), "utf8");
      expect(dart).toContain("library mod;");
    }
  });

  test("mixed with .d.ts inputs, each keeps its own output", async () => {
    const root = await project({ "a.d.ts": VALID, "b.d.mts": VALID, "c.d.cts": VALID });
    const result = run(root, "-d", "*.d.{ts,mts,cts}", "-o", "out");
    expect(result.status).toBe(0);
    for (const name of ["a", "b", "c"]) expect(existsSync(join(root, "out", `${name}.dart`)), name).toBe(true);
  });

  test("dual-package typings: the .d.ts wins and a notice names the skipped file", async () => {
    const root = await project({ "x.d.ts": VALID, "x.d.mts": "export declare const other: string;\n" });
    const result = run(root, "-d", "*.d.{ts,mts}", "-o", "out");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("Skipping x.d.mts: x.d.ts describes the same API");
    expect(await readFile(join(root, "out", "x.dart"), "utf8")).toContain("answer");
  });

  test("a true output collision is an error naming both inputs", async () => {
    const root = await project({ "x.d.ts": VALID, "x.d.mts": VALID });
    const result = run(root, "-d", "x.d.ts", "x.d.mts", "-o", "out");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("x.d.mts");
    expect(result.stderr).toContain("x.d.ts");
    expect(result.stderr).toContain("x.dart");
    expect(existsSync(join(root, "out"))).toBe(false);
  });
});

describe("link failures are visible in the default output", () => {
  test("a broken reference states the count without -l and still exits 0", async () => {
    const root = await project({ "x.d.ts": "export declare const a: Missing;\n" });
    const result = run(root, "-d", "x.d.ts", "-o", "out");
    expect(result.status).toBe(0);
    expect(result.stderr).toContain(
      "Link report: 1 broken symbol(s), 0 ambiguous reference(s); rerun with -lv for the full linker report",
    );
  });

  test("a fully resolved run prints no link warning", async () => {
    const root = await project({ "x.d.ts": VALID });
    const result = run(root, "-d", "x.d.ts", "-o", "out");
    expect(result.status).toBe(0);
    expect(result.stderr).not.toContain("Link report");
  });
});

describe("js_facade_gen invocation shapes", () => {
  test("positional input without -o prints the single library to stdout, logs to stderr", async () => {
    const root = await project({ "x.d.ts": VALID });
    const written = run(root, "-d", "x.d.ts", "-o", "out");
    expect(written.status).toBe(0);

    const result = run(root, "x.d.ts");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(await readFile(join(root, "out", "x.dart"), "utf8"));
    expect(result.stderr).toContain("Processing files...");
    expect(existsSync(join(root, "dart_out"))).toBe(false);
  });

  test("with -l the pipeline's own logging also stays off stdout", async () => {
    const root = await project({ "x.d.ts": VALID });
    const result = run(root, "x.d.ts", "-l");
    expect(result.status).toBe(0);
    expect(result.stdout.startsWith("// Generated by dart_bindgen")).toBe(true);
    expect(result.stdout).not.toContain("Processing");
    expect(result.stdout).not.toContain("Source Path Resolution");
    expect(result.stderr).toContain("Source Path Resolution Summary");
  });

  test("a multi-library result in stdout mode is an error asking for --destination", async () => {
    const root = await project({ "a.d.ts": VALID, "b.d.ts": VALID });
    const result = run(root, "a.d.ts", "b.d.ts");
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("--destination");
    expect(existsSync(join(root, "dart_out"))).toBe(false);
  });

  test("stdout mode prints nothing on a syntax error", async () => {
    const root = await project({ "trigger.d.ts": TRIGGER });
    const result = run(root, "trigger.d.ts");
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/trigger\.d\.ts:1:\d+ TS1005/);
  });

  test("--destination is -o, with positional inputs", async () => {
    const root = await project({ "a.d.ts": VALID, "b.d.ts": VALID });
    const result = run(root, "--destination=out", "a.d.ts", "b.d.ts");
    expect(result.status).toBe(0);
    for (const name of ["a", "b"]) expect(existsSync(join(root, "out", `${name}.dart`))).toBe(true);
  });

  test("-d without positional inputs and without -o still writes ./dart_out", async () => {
    const root = await project({ "x.d.ts": VALID });
    const result = run(root, "-d", "x.d.ts");
    expect(result.status).toBe(0);
    expect(existsSync(join(root, "dart_out", "x.dart"))).toBe(true);
  });

  test("--base-path sets the root output paths are relative to", async () => {
    const root = await project({ "types/sub/a.d.ts": VALID });
    const inferred = run(root, "--destination=inferred", "types/sub/a.d.ts");
    expect(inferred.status).toBe(0);
    expect(existsSync(join(root, "inferred", "a.dart"))).toBe(true);

    const based = run(root, "--destination=based", "--base-path=types", "types/sub/a.d.ts");
    expect(based.status).toBe(0);
    expect(existsSync(join(root, "based", "sub", "a.dart"))).toBe(true);
  });

  test("an input outside --base-path is an error naming it", async () => {
    const root = await project({ "types/a.d.ts": VALID, "other/b.d.ts": VALID });
    const result = run(root, "--destination=out", "--base-path=types", "types/a.d.ts", "other/b.d.ts");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("lies outside --base-path types");
    expect(result.stderr).toContain("b.d.ts");
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("--skip-formatting is accepted and changes nothing", async () => {
    const root = await project({ "x.d.ts": VALID });
    const plain = run(root, "x.d.ts");
    const skipped = run(root, "x.d.ts", "--skip-formatting");
    expect(skipped.status).toBe(0);
    expect(skipped.stdout).toBe(plain.stdout);
  });

  test("--help lists main Options before js_facade_gen compatibility (RS-08)", async () => {
    const root = await project({ "x.d.ts": VALID });
    const result = run(root, "--help");
    expect(result.status).toBe(0);
    const optionsIdx = result.stdout.indexOf("Options:");
    const compatIdx = result.stdout.indexOf("js_facade_gen compatibility:");
    expect(optionsIdx).toBeGreaterThan(-1);
    expect(compatIdx).toBeGreaterThan(optionsIdx);
  });

  test("glob patterns naming node_modules match files inside node_modules (RS-03)", async () => {
    const root = await project({
      "node_modules/@types/demo/index.d.ts": VALID,
      "src/app.d.ts": "export declare const app: number;\n",
    });
    const scoped = run(root, "-d", "node_modules/@types/demo/*.d.ts", "-o", "out");
    expect(scoped.status).toBe(0);
    expect(existsSync(join(root, "out", "index.dart"))).toBe(true);

    const broad = run(root, "-d", "**/*.d.ts", "-o", "out2");
    expect(broad.status).toBe(0);
    expect(existsSync(join(root, "out2", "app.dart"))).toBe(true);
    expect(existsSync(join(root, "out2", "index.dart"))).toBe(false);
  });

  test.each([
    ["--generate-html", "dart:html"],
    ["--rename-conflicting-types", "distinct Dart names"],
    ["--explicit-static", "static"],
    ["--trust-js-types", "@anonymous"],
  ])("%s exits 1 with a one-line explanation and generates nothing", async (flag, phrase) => {
    const root = await project({ "x.d.ts": VALID });
    const result = run(root, "-d", "x.d.ts", "-o", "out", flag);
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    const lines = result.stderr.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`${flag} is not supported:`);
    expect(lines[0]).toContain(phrase);
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("an unknown flag is rejected", async () => {
    const root = await project({ "x.d.ts": VALID });
    const result = run(root, "-d", "x.d.ts", "-o", "out", "--frobnicate");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Unknown argument: frobnicate");
    expect(existsSync(join(root, "out"))).toBe(false);
  });

  test("no input at all is an error", async () => {
    const root = await project({});
    const result = run(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("No input given");
  });
});

describe("--target selects the output format (D-06)", () => {
  test("no --target writes dart:js_interop output for h3.d.ts (the default, D-43)", async () => {
    const root = await project({});
    const result = run(root, "-o", "out", resolve("def_files/h3/h3.d.ts"));
    expect(result.status, result.stderr).toBe(0);
    const dart = await readFile(join(root, "out", "h3.dart"), "utf8");
    expect(dart).toContain("extension type");
    expect(dart).toContain("import 'dart:js_interop';");
  });

  test("the default is js_interop; --target package:js writes package:js bindings", async () => {
    const root = await project({ "a.d.ts": "export declare function greet(name: string): Promise<string>;\n" });
    expect(run(root, "-o", "plain", "a.d.ts").status).toBe(0);
    const plain = await readFile(join(root, "plain", "a.dart"), "utf8");
    expect(plain).toContain("import 'dart:js_interop';");
    expect(plain).toContain('@JS("greet")\nexternal JSPromise<JSString> greet(String name);');

    expect(run(root, "-o", "named", "--target", "js_interop", "a.d.ts").status).toBe(0);
    expect(await readFile(join(root, "named", "a.dart"), "utf8")).toBe(plain);

    const result = run(root, "-o", "legacy", "--target", "package:js", "a.d.ts");
    expect(result.status).toBe(0);
    const dart = await readFile(join(root, "legacy", "a.dart"), "utf8");
    expect(dart).toContain("import 'package:js/js.dart';");
    expect(dart).not.toContain("dart:js_interop");
  });

  test("stdout mode prints the js_interop library", async () => {
    const root = await project({ "a.d.ts": VALID });
    const result = run(root, "--target=js_interop", "a.d.ts");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('@JS("answer")\nexternal num get answer;');
  });

  test("an unknown target exits 1 naming the choices, and writes nothing", async () => {
    const root = await project({ "a.d.ts": VALID });
    const result = run(root, "-o", "out", "--target", "dart:js_interop", "a.d.ts");
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/package:js/);
    expect(result.stderr).toMatch(/js_interop/);
    expect(existsSync(join(root, "out"))).toBe(false);
  });
});

describe("watch mode reports like a one-shot run", () => {
  const MISSING = "export interface A { [Symbol.iterator](): Iterator<number> }\nexport declare const a: Missing;\n";

  async function until(predicate: () => boolean | Promise<boolean>, what: string, timeoutMs = 25_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!(await predicate())) {
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await new Promise((done) => setTimeout(done, 50));
    }
  }

  /** Ends the process, and fails if it had ended by itself: `-w` runs until it is stopped. */
  async function stop(child: ChildProcess): Promise<void> {
    const ended = child.exitCode ?? child.signalCode;
    if (ended === null) {
      child.kill("SIGTERM");
      await new Promise((done) => child.once("exit", done));
    }
    expect(ended, "the watching process ended by itself").toBeNull();
  }

  test("warnings, link failures and syntax errors appear on the first build and after edits", async () => {
    const root = await project({ "t.d.ts": MISSING });
    const oneShot = run(root, "-d", "t.d.ts", "-o", "oneshot");
    expect(oneShot.status).toBe(0);

    let stdout = "";
    let stderr = "";
    const child: ChildProcess = spawn(process.execPath, [cli, "-d", "t.d.ts", "-o", "watched", "-w"], { cwd: root });
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr!.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    try {
      await until(() => stdout.includes("Watching"), "the initial build");
      // Every warning line the one-shot run printed is printed by the first watch build.
      for (const line of oneShot.stderr.split("\n").filter(Boolean)) expect(stderr, line).toContain(line);
      expect(stderr).toContain("Semantic analysis: 1 diagnostic(s)");
      expect(stderr).toContain("Link report: 1 broken symbol(s)");

      stderr = "";
      await writeFile(join(root, "t.d.ts"), `${MISSING}export declare const b: AlsoMissing;\n`);
      await until(() => stdout.includes("Rebuilt (t.d.ts)"), "the rebuild");
      expect(stderr).toContain("Semantic analysis: 1 diagnostic(s)");
      expect(stderr).toContain("Link report: 2 broken symbol(s)");

      stderr = "";
      await writeFile(join(root, "t.d.ts"), TRIGGER);
      await until(() => stderr.includes("TS1005"), "the syntax errors");
      expect(stderr).toMatch(/t\.d\.ts:1:\d+ TS1005 /);
      await until(() => stdout.includes("generation error(s); nothing written"), "the failed-build status");
    } finally {
      await stop(child);
    }
  }, 90_000);

  /**
   * HG-7: the watched directory is the inputs' common directory segment by segment (`CA-15`): with inputs in
   * `types` and `types2` it is their parent, so an edit in either rebuilds. And a file an input imports that did
   * not exist when the watch started is picked up once it is created (`DAR-016`).
   */
  test("inputs in sibling directories sharing a prefix are all watched; a missing import is picked up when created", async () => {
    const root = await project({
      "src/types/a.d.ts": 'import { C } from "./c";\nexport declare const a: C;\n',
      "src/types2/b.d.ts": "export declare const b: number;\n",
      "shared/s.d.ts": "export interface S { x: number }\n",
    });
    let stdout = "";
    const child: ChildProcess = spawn(
      process.execPath,
      [cli, "-d", "src/types/a.d.ts", "src/types2/b.d.ts", "-o", "watched", "-w"],
      { cwd: root },
    );
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    try {
      await until(() => stdout.includes("Watching"), "the initial build");
      expect(stdout).toMatch(/Watching src for changes/);
      await writeFile(join(root, "src/types2/b.d.ts"), 'import { S } from "../../shared/s";\nexport declare const b: string;\nexport declare const s: S;\n');
      await until(() => /Rebuilt \([^)]*b\.d\.ts/.test(stdout), "the rebuild of types2/b.d.ts");
      await until(async () => (await readFile(join(root, "watched/types2/b.dart"), "utf8")).includes("String get b"), "the new b.dart");

      // A file imported from outside the inputs' directory is watched too (RS-25).
      await writeFile(join(root, "shared/s.d.ts"), "export interface S { y: string }\n");
      await until(() => /Rebuilt \([^)]*shared[/\\]s\.d\.ts/.test(stdout), "the rebuild of shared/s.d.ts");

      await writeFile(join(root, "src/types/c.d.ts"), "export interface C { x: number }\n");
      await until(() => existsSync(join(root, "watched/types/c.dart")), "c.dart");
      await until(
        async () => (await readFile(join(root, "watched/types/a.dart"), "utf8")).includes("import 'c.dart' show C;"),
        "a.dart importing c.dart",
      );
    } finally {
      await stop(child);
    }
  }, 90_000);

  // A link's removal is reported as the link alone, not as a `.ts` file (D-16), and by Node 22 on Linux not at all
  // (VFY-004). Windows needs a privilege to link.
  test.skipIf(process.platform === "win32")("removing, restoring and reinstalling a linked package rebuilds", async () => {
    const root = await project({
      "store/pkg/index.d.ts": "export interface Dep { x: number }\n",
      "proj/main.d.ts": 'import { Dep } from "pkg";\nexport declare const d: Dep;\n',
      "proj/node_modules/.keep": "",
    });
    const link = () => symlinkSync(join(root, "store/pkg"), join(root, "proj/node_modules/pkg"));
    link();
    const mainHas = (text: string) => async () => (await readFile(join(root, "watched/main.dart"), "utf8")).includes(text);
    let stdout = "";
    const child: ChildProcess = spawn(process.execPath, [cli, "-d", "proj/main.d.ts", "-o", "watched", "-w"], { cwd: root });
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    try {
      await until(() => stdout.includes("Watching"), "the initial build");
      await rm(join(root, "proj/node_modules/pkg"));
      await until(mainHas("typedef Dep"), "main.dart without the package");
      link();
      await until(mainHas("show Dep"), "main.dart with the package again");

      // The directory the links are in goes and comes back, as a reinstall does it.
      await rm(join(root, "proj/node_modules"), { recursive: true });
      await until(mainHas("typedef Dep"), "main.dart without node_modules");
      await mkdir(join(root, "proj/node_modules"));
      await new Promise((done) => setTimeout(done, 400));
      link();
      await until(mainHas("show Dep"), "main.dart after the reinstall");
      await rm(join(root, "proj/node_modules/pkg"));
      await until(mainHas("typedef Dep"), "main.dart without the package, after the reinstall");
    } finally {
      await stop(child);
    }
  }, 90_000);

  // The same for a link no package lookup resolves, and for a plain folder, in a project opened as it is and through a
  // link (`/tmp` on macOS is one). Every step ends at what a cold build writes.
  test.skipIf(process.platform === "win32").each([
    ["opened by its real path", "."],
    ["opened through a link", "opened"],
  ])("a linked folder and a plain one that leave, return or lead elsewhere rebuild, %s", async (_, opened) => {
    const root = await project({
      "store/one/index.d.ts": "export interface Dep { one: number }\n",
      "store/two/index.d.ts": "export interface Dep { two: number }\n",
      "proj/sub/deep/index.d.ts": "export interface Plain { x: number }\n",
      "proj/main.d.ts": [
        'import { Dep } from "./vendor/pkg";',
        'import { Far } from "../far/pkg";',
        'import { Plain } from "./sub/deep";',
        "export declare const d: Dep;",
        "export declare const f: Far;",
        "export declare const p: Plain;\n",
      ].join("\n"),
      "store/far/index.d.ts": "export interface Far { far: number }\n",
      "proj/vendor/.keep": "",
      "far/.keep": "",
    });
    if (opened !== ".") symlinkSync(root, join(root, opened));
    const link = (from: string, to: string) => symlinkSync(join(root, to), join(root, from));
    link("proj/vendor/pkg", "store/one");
    link("far/pkg", "store/far");
    const args = (out: string) => ["-d", join(root, opened, "proj/main.d.ts"), "-o", join(root, out)];
    const text = async (out: string) => {
      const files = (await readdir(join(root, out), { recursive: true })).filter((file) => file.endsWith(".dart")).sort();
      return (await Promise.all(files.map(async (file) => `${file}\n${await readFile(join(root, out, file), "utf8")}`))).join("\n");
    };
    let stdout = "";
    const child: ChildProcess = spawn(process.execPath, [cli, ...args("watched"), "-w"], { cwd: root });
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    let count = 0;
    const step = async (what: string, expected: string, change: () => Promise<unknown> | void) => {
      await change();
      const cold = `cold-${count++}`;
      expect(run(root, ...args(cold)).status).toBe(0);
      const wanted = await text(cold);
      expect(wanted, what).toContain(expected);
      await until(async () => (await text("watched").catch(() => "")) === wanted, what);
    };
    try {
      await until(() => stdout.includes("Watching"), "the initial build");
      await step("the link is removed", "typedef Dep", () => rm(join(root, "proj/vendor/pkg")));
      await step("the link is back", "get one", () => link("proj/vendor/pkg", "store/one"));
      await step("the link leads elsewhere", "get two", async () => {
        await rm(join(root, "proj/vendor/pkg"));
        link("proj/vendor/pkg", "store/two");
      });
      await step("a file behind the link is edited", "get three", () =>
        writeFile(join(root, "store/two/index.d.ts"), "export interface Dep { three: number }\n"),
      );
      await step("a link outside the inputs is removed", "typedef Far", () => rm(join(root, "far/pkg")));
      await step("and is back", "get far", () => link("far/pkg", "store/far"));
      await step("the plain folder is moved away", "typedef Plain", () => rename(join(root, "proj/sub"), join(root, "away")));
      await step("and back", "get x", () => rename(join(root, "away"), join(root, "proj/sub")));
      await step("the plain folder is removed", "typedef Plain", () => rm(join(root, "proj/sub"), { recursive: true }));
    } finally {
      await stop(child);
    }
  }, 90_000);

  // A package manager makes folders and removes them at once. Node 22 on Linux reports one that vanishes while it is
  // being read as a watcher error, which ended the process.
  test("folders that appear and vanish do not end the watch", async () => {
    const root = await project({ "proj/main.d.ts": "export declare const a: number;\n", "proj/node_modules/.keep": "" });
    let stdout = "";
    const child: ChildProcess = spawn(process.execPath, [cli, "-d", "proj/main.d.ts", "-o", "watched", "-w"], { cwd: root });
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    try {
      await until(() => stdout.includes("Watching"), "the initial build");
      const churn = `
        const { mkdirSync, rmSync, writeFileSync } = require("fs");
        for (const end = Date.now() + 2500, i = { n: 0 }; Date.now() < end; i.n++) {
          const folder = process.argv[1] + "/tmp_" + process.pid + "_" + (i.n % 7);
          mkdirSync(folder + "/a/b/c", { recursive: true });
          writeFileSync(folder + "/a/b/x.txt", "");
          rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
        }`;
      await Promise.all(
        [0, 1, 2].map(
          () => new Promise((done) => spawn(process.execPath, ["-e", churn, join(root, "proj/node_modules")]).once("exit", done)),
        ),
      );
      await writeFile(join(root, "proj/main.d.ts"), "export declare const edited: string;\n");
      await until(
        async () => (await readFile(join(root, "watched/main.dart"), "utf8")).includes("edited"),
        "the edit after the churn",
      );
    } finally {
      await stop(child);
    }
  }, 90_000);
});

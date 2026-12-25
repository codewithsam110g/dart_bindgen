/**
 * Consumers of two things only a Dart program can judge, in both outputs; opt-in with the Dart gate
 * (`pnpm test:dart`): an inferred type with a written form binds as that type (D-53), and a dependency on
 * another Windows drive is imported by a path that exists.
 */
import { execFileSync } from "child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createMemoryFileSystem, generate } from "../../src/api/index";
import { writeFiles } from "../../src/api/node";
import { dartExecutable } from "../../tools/dart";

const ENABLED = process.env.DARTIFY_DART === "1";

const SOURCES = {
  "C:/proj/main.d.ts": `import { Dep } from "dep";
export declare const dep: Dep;
export declare class W {
  counter = 1n;
  flag? = true;
}
export declare let big = 1n;
export declare const nothing = null;
`,
  "D:/lib/dep.d.ts": "export interface Dep { x: number; }\n",
  "C:/proj/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, paths: { dep: ["D:/lib/dep.d.ts"] } } }),
};

/** Each line is a static error if the member were the `JSAny?` placeholder, or if the import did not resolve. */
const CONSUMER = `import 'main.dart';

void use(W w) {
  final JSBigInt counter = w.counter;
  final bool? flag = w.flag;
  final JSBigInt other = big;
  final num x = dep.x;
  print([counter, flag, other, x, nothing]);
}
`;

describe.skipIf(!ENABLED)("inferred types and cross-drive dependencies compile", () => {
  let root = "";
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "dartify-consumer-"));
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  // `JSBigInt` is dart:js_interop's in one output and the library's own declaration in the other.
  test.each([
    ["js_interop", "web: ^1.1.1", "import 'dart:js_interop';\n"],
    ["package:js", "js: ^0.6.7", ""],
  ] as const)("%s", async (target, dependency, imports) => {
    const result = await generate({
      fileSystem: createMemoryFileSystem(SOURCES),
      inputs: ["C:/proj/main.d.ts"],
      tsconfig: "C:/proj/tsconfig.json",
      target,
    });
    expect(result.ok).toBe(true);
    const project = join(root, target.replace(":", "_"));
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, "pubspec.yaml"), `name: dc\nenvironment:\n  sdk: ">=3.4.0 <4.0.0"\ndependencies:\n  ${dependency}\n`);
    await writeFiles(result.files, join(project, "lib"));
    writeFileSync(join(project, "lib", "consumer.dart"), imports + CONSUMER);
    const dart = (...args: string[]) => execFileSync(dartExecutable(), args, { cwd: project, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    dart("pub", "get");
    // Infos (`dart:html` deprecation) are not failures; errors and warnings exit nonzero.
    expect(() => dart("analyze", "lib")).not.toThrow();
  }, 600_000);
});

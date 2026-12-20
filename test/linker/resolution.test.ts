import { describe, expect, test } from "vitest";
import { renderTestProject, withTestProject } from "./test-project";

describe("S2 project resolution", () => {
  test("resolves a bare module to one explicit declaration input", async () => {
    await withTestProject(
      {
        "geojson.d.ts": "export interface Feature {}",
        "leaflet.d.ts":
          'import * as geojson from "geojson"; export interface Layer { feature: geojson.Feature }',
      },
      ({ analysis, files }) => {
        expect(analysis.resolution.unresolved).toEqual([]);
        expect(analysis.resolution.fallbacks).toEqual([
          expect.objectContaining({
            specifier: "geojson",
            resolvedFile: files.get("geojson.d.ts"),
            strategy: "explicitInput",
          }),
        ]);
        expect(analysis.link.broken).toBe(0);
      },
    );
  });

  test("does not choose between ambiguous explicit inputs", async () => {
    await withTestProject(
      {
        "a/foo.d.ts": "export interface A {}",
        "b/foo.d.ts": "export interface B {}",
        "use.d.ts": 'import * as foo from "foo"; export type T = foo.A;',
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([
          expect.objectContaining({
            specifier: "foo",
            reason: "ambiguousExplicitInput",
            candidates: expect.arrayContaining([
              expect.stringContaining("/a/foo.d.ts"),
              expect.stringContaining("/b/foo.d.ts"),
            ]),
          }),
        ]);
      },
    );
  });

  test("uses the common input ancestor and preserves sibling paths", async () => {
    const report = await renderTestProject({
      "a/x.d.ts": "export interface A {}",
      "b/x.d.ts": "export interface B {}",
    });
    expect([...report.files.keys()].sort()).toEqual([
      expect.stringMatching(/[\\/]out[\\/]a[\\/]x\.dart$/),
      expect.stringMatching(/[\\/]out[\\/]b[\\/]x\.dart$/),
    ]);
  });

  // A directive is unresolved only when TypeScript itself could not resolve
  // it: the report reads the compiler's resolution, not re-derived file names.
  test("a relative types reference to a sibling declaration resolves", async () => {
    await withTestProject(
      {
        "lib.d.ts": '/// <reference types="./dep" />\nexport interface L { n: number }\n',
        "dep.d.ts": "export interface D { n: number }\n",
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([]);
      },
    );
  });

  test("a relative types reference with an explicit .d.ts spelling resolves", async () => {
    await withTestProject(
      {
        "lib.d.ts": '/// <reference types="./dep.d.ts" />\nexport interface L { n: number }\n',
        "dep.d.ts": "export interface D { n: number }\n",
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([]);
      },
    );
  });

  test("a relative types reference to a directory with an index resolves", async () => {
    await withTestProject(
      {
        "lib.d.ts": '/// <reference types="./dir" />\nexport interface L { n: number }\n',
        "dir/index.d.ts": "export interface Dir { d: number }\n",
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([]);
      },
    );
  });

  test("an extensionless reference path to a sibling declaration resolves", async () => {
    await withTestProject(
      {
        "lib.d.ts": '/// <reference path="./dep" />\nexport interface L { n: number }\n',
        "dep.d.ts": "export interface D { n: number }\n",
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([]);
      },
    );
  });

  test("a reference path the compiler cannot resolve is still reported", async () => {
    await withTestProject(
      {
        "lib.d.ts": '/// <reference path="./missing" />\nexport interface L { n: number }\n',
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([
          expect.objectContaining({
            specifier: "./missing",
            kind: "path",
            reason: "notFound",
          }),
        ]);
      },
    );
  });

  test("a reference path with a .ts spelling the compiler cannot resolve is reported", async () => {
    // TypeScript does not map a reference path's .ts spelling to a .d.ts
    // file: the directive really does not resolve, so the report says so.
    await withTestProject(
      {
        "lib.d.ts":
          '/// <reference path="./dep.ts" />\nimport { D } from "./dep";\nexport interface L { dep: D }\n',
        "dep.d.ts": "export interface D { n: number }\n",
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([
          expect.objectContaining({
            specifier: "./dep.ts",
            kind: "path",
            reason: "notFound",
          }),
        ]);
      },
    );
  });

  test("a missing package types reference is still reported", async () => {
    await withTestProject(
      {
        "lib.d.ts":
          '/// <reference types="missing-types-pkg" />\nexport interface L { n: number }\n',
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([
          expect.objectContaining({
            specifier: "missing-types-pkg",
            kind: "types",
            reason: "notFound",
          }),
        ]);
      },
    );
  });

  test("an export from a module that does not resolve is still reported", async () => {
    await withTestProject(
      {
        "lib.d.ts": 'export { D } from "./missing-mod";\n',
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([
          expect.objectContaining({
            specifier: "./missing-mod",
            kind: "export",
            reason: "notFound",
          }),
        ]);
      },
    );
  });

  // A module reference is resolved when the compiler's own module resolution
  // found a file that is part of the compilation.
  test("a package whose typings are an ambient module declaration resolves", async () => {
    await withTestProject(
      {
        "lib.d.ts":
          'import { Ambient } from "ambientpkg";\nexport interface L { a: Ambient }\n',
        "node_modules/ambientpkg/package.json":
          '{"name":"ambientpkg","version":"1.0.0","types":"index.d.ts"}\n',
        "node_modules/ambientpkg/index.d.ts":
          'declare module "ambientpkg" {\n  export interface Ambient { a: number }\n}\n',
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([]);
      },
    );
  });

  test("an import() type to a declaration that resolves is not reported", async () => {
    await withTestProject(
      {
        "lib.d.ts": 'export type X = import("./dep").D;\n',
        "dep.d.ts": "export interface D { n: number }\n",
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([]);
      },
    );
  });

  test("an import() type to a module that does not resolve is reported", async () => {
    await withTestProject(
      {
        "lib.d.ts": 'export type X = import("./missing-mod").D;\n',
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([
          expect.objectContaining({
            specifier: "./missing-mod",
            kind: "import",
            reason: "notFound",
          }),
        ]);
      },
    );
  });

  test("an import equals to a declaration that resolves is not reported", async () => {
    await withTestProject(
      {
        "lib.d.ts": 'import D = require("./dep");\nexport type X = D;\n',
        "dep.d.ts": "export interface D { n: number }\n",
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([]);
      },
    );
  });

  test("an import equals to a module that does not resolve is reported", async () => {
    await withTestProject(
      {
        "lib.d.ts": 'import D = require("./missing-mod");\nexport type X = D;\n',
      },
      ({ analysis }) => {
        expect(analysis.resolution.unresolved).toEqual([
          expect.objectContaining({
            specifier: "./missing-mod",
            kind: "import",
            reason: "notFound",
          }),
        ]);
      },
    );
  });

  test("treats an explicit tsconfig module policy as authoritative", async () => {
    await withTestProject(
      {
        "base.d.ts": "export interface Base {}",
        "derived.d.ts":
          'import { Base } from "./base"; export interface Derived { base: Base }',
      },
      ({ analysis }) => {
        expect(
          analysis.resolution.unresolved.map((issue) => issue.specifier),
        ).toContain("./base");
        expect(analysis.resolution.fallbacks).toEqual([]);
      },
      {
        tsConfig: {
          compilerOptions: {
            target: "ES2020",
            module: "ESNext",
            moduleResolution: "NodeNext",
          },
        },
      },
    );
  });
});

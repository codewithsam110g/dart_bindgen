import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { describe, expect, test } from "vitest";
import { generate, type GenerateResult } from "../../src/api/index";
import { createNodeFileSystem, toCorePath } from "../../src/api/node";
import { scratchDirectory } from "./fixtures";

/**
 * A declaration file reached through a symlink is read once (I-09): the real
 * path is its identity, the spelling the user gave names it in output paths
 * and messages, and a run over the symlinked spelling writes what a run over
 * the real paths writes. Skipped with a reason where the platform cannot
 * create symlinks.
 */

/** Whether this platform can create a symlink, and the reason when it cannot. */
function symlinkSupport(): { ok: true } | { ok: false; reason: string } {
  const root = scratchDirectory("dart-bindgen-symlink-probe-");
  try {
    mkdirSync(join(root, "target"), { recursive: true });
    writeFileSync(join(root, "target/probe.d.ts"), "");
    symlinkSync(join(root, "target"), join(root, "link"));
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: `the platform cannot create symlinks: ${(error as Error).message}` };
  }
}

const support = symlinkSupport();
const skipReason = support.ok ? undefined : (support as { ok: false; reason: string }).reason;

/** `main.d.ts` references `dep.d.ts`, which references `main.d.ts` back: the phaser/matter shape. */
const MAIN = `/// <reference types="./dep" />

declare namespace App {
  interface Image {
    setSize(width: number, height: number): void;
    frame: Frame;
    bounds: { left: number; top: number };
  }
  interface Frame {
    x: number;
  }
}

declare function mark(image: App.Image, marker: AppDep.Marker): void;
`;

const DEP = `/// <reference types="./main" />

declare namespace AppDep {
  interface Marker {
    tag: string;
  }
}
`;

/** Every file as a sorted `[path, content]` list: the run's whole output. */
function view(result: GenerateResult): [string, string][] {
  return result.files.map((file) => [file.path, file.content] as [string, string]).sort(([a], [b]) => a.localeCompare(b));
}

describe.skipIf(!support.ok)(`symlinked inputs${skipReason ? ` (skipped: ${skipReason})` : ""}`, () => {
  test("a reference pair through a symlinked directory writes what the real paths write", async () => {
    const root = scratchDirectory("dart-bindgen-symlink-");
    mkdirSync(join(root, "real/pkg"), { recursive: true });
    writeFileSync(join(root, "real/pkg/main.d.ts"), MAIN);
    writeFileSync(join(root, "real/pkg/dep.d.ts"), DEP);
    symlinkSync(join(root, "real/pkg"), join(root, "link"));
    const fileSystem = createNodeFileSystem();

    for (const target of ["js_interop", "package:js"] as const) {
      const linked = await generate({ fileSystem, inputs: [toCorePath(join(root, "link/main.d.ts"))], target });
      const real = await generate({ fileSystem, inputs: [toCorePath(join(root, "real/pkg/main.d.ts"))], target });
      expect(linked.ok, `${target}: the symlinked run succeeds`).toBe(true);
      expect(real.ok, `${target}: the real-path run succeeds`).toBe(true);

      // The same files, byte for byte: no second library under the real path's
      // spelling, no doubled member.
      expect(view(linked), `${target}: the output equals the real-path run`).toEqual(view(real));
      const paths = linked.files.map((file) => file.path).sort();
      expect(paths, `${target}: no stray library path`).toEqual(["dep.dart", "main.dart"].sort());

      // One read of `main.d.ts`: `setSize` is declared once, and the two copies
      // never meet in a merge.
      const main = linked.files.find((file) => file.path === "main.dart")!;
      expect(main.content.match(/setSize\(/g), `${target}: setSize is not doubled`).toHaveLength(1);
      expect(main.content, `${target}: no overload-renamed members`).not.toMatch(/setSize_\d|frame_\d|bounds_\d/);
      const codes = linked.diagnostics.map((diagnostic) => diagnostic.code);
      expect(codes, `${target}: no merge conflict from a double read`).not.toContain("DECLARATION_MERGE_CONFLICT");
      expect(codes, `${target}: no duplicate declaration group`).not.toContain("UNSUPPORTED_DECLARATION_GROUP");
    }
  });

  test("a pnpm-style layout generates and links: the dependency resolves from the real location", async () => {
    // `node_modules/pkg` is a symlink into the store; `pkg`'s typings import
    // "dep", which only the real location's node_modules holds — the pnpm
    // layout real package installs get.
    const root = scratchDirectory("dart-bindgen-pnpm-");
    mkdirSync(join(root, "store/.pnpm/dep@1.0.0/node_modules/dep"), { recursive: true });
    mkdirSync(join(root, "store/.pnpm/pkg@1.0.0/node_modules/pkg"), { recursive: true });
    mkdirSync(join(root, "proj/node_modules"), { recursive: true });
    writeFileSync(
      join(root, "store/.pnpm/dep@1.0.0/node_modules/dep/index.d.ts"),
      "export interface Marker {\n  tag: string;\n}\n",
    );
    writeFileSync(
      join(root, "store/.pnpm/pkg@1.0.0/node_modules/pkg/index.d.ts"),
      'import { Marker } from "dep";\n\nexport declare function use(marker: Marker): void;\n',
    );
    symlinkSync(
      join(root, "store/.pnpm/dep@1.0.0/node_modules/dep"),
      join(root, "store/.pnpm/pkg@1.0.0/node_modules/dep"),
    );
    symlinkSync(
      join(root, "store/.pnpm/pkg@1.0.0/node_modules/pkg"),
      join(root, "proj/node_modules/pkg"),
    );

    const result = await generate({
      fileSystem: createNodeFileSystem(),
      inputs: [toCorePath(join(root, "proj/node_modules/pkg/index.d.ts"))],
    });
    expect(result.ok).toBe(true);
    // The run hands TypeScript the real path of the input, so "dep" — which
    // only the real location can resolve — resolves, and the program links.
    expect(result.reports.resolution.unresolved).toEqual([]);
    expect(result.reports.resolution.packageDependencies).toEqual([
      toCorePath(join(root, "store/.pnpm/dep@1.0.0/node_modules/dep/index.d.ts")),
    ]);
    expect(result.reports.link.broken).toBe(0);
    expect(result.reports.link.valid).toBeGreaterThan(0);
    // `Marker` is a real type in the output, not a degraded alias.
    const all = result.files.map((file) => file.content).join("\n");
    expect(all).not.toContain("typedef Marker = JSAny?");
    expect(all).toContain("Marker");
    expect(result.files.map((file) => file.path)).toContain("index.dart");
    expect(result.files.some((file) => file.path.includes("dep@1.0.0"))).toBe(true);
  });
});

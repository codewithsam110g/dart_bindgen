import { mkdtemp, mkdir, rm, writeFile } from "fs/promises";
import { realpathSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { Transpiler, AnalysisReport, RenderReport } from "../../src/transpiler";
import { toCorePath } from "../../src/api/node";
import { OutputTarget } from "../../src/engine/emitter/targets";
import { Symbol } from "../../src/symbol";

export interface TestProject {
  root: string;
  /** Absolute path by the relative name the source was written under — a core path, the FQNs' own form. */
  files: Map<string, string>;
  analysis: AnalysisReport;
  symbols: ReadonlyMap<string, readonly Symbol[]>;
}

export async function withTestProject<T>(
  sources: Record<string, string>,
  run: (project: TestProject) => Promise<T> | T,
  options: { tsConfig?: object } = {},
): Promise<T> {
  // Under the real path of the temp directory: a file's identity is its real
  // path (I-09), and a `/var`-style symlinked tmpdir would make the FQNs the
  // tests spell differ from them.
  const root = await mkdtemp(join(realpathSync(tmpdir()), "dartify-s2-"));
  const files = new Map<string, string>();
  const natives: string[] = [];
  try {
    for (const [relativePath, source] of Object.entries(sources)) {
      const file = join(root, relativePath);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, source, "utf8");
      // The map holds core paths: the tests build FQNs from them and the core
      // keys everything by `/` separators, whatever the platform's native ones
      // are (I-12). The Transpiler gets the native paths.
      files.set(relativePath, toCorePath(file));
      natives.push(file);
    }

    let tsConfigFilePath: string | undefined;
    if (options.tsConfig) {
      tsConfigFilePath = join(root, "tsconfig.json");
      await writeFile(
        tsConfigFilePath,
        JSON.stringify(options.tsConfig),
        "utf8",
      );
    }

    const { analysis, program } = await new Transpiler({
      files: natives,
      tsConfigFilePath,
    }).analyzeProgram();
    return await run({
      root,
      files,
      analysis,
      symbols: program.symbols,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

export async function renderTestProject(
  sources: Record<string, string>,
  target?: OutputTarget,
): Promise<RenderReport> {
  const root = await mkdtemp(join(realpathSync(tmpdir()), "dartify-s2-render-"));
  try {
    const files: string[] = [];
    for (const [relativePath, source] of Object.entries(sources)) {
      const file = join(root, relativePath);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, source, "utf8");
      files.push(file);
    }
    return await new Transpiler({ files, outDir: join(root, "out"), ...(target ? { target } : {}) }).render();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

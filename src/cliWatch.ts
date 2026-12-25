/**
 * The CLI's watch mode (`-w`): the one place the CLI reaches past the public
 * entries into the pipeline, until the build-session API of `2.1.0` replaces it.
 * One incremental `WatchSession`, rebuilt on every change under the inputs'
 * common directory. Native paths throughout: the session works on disk.
 */
import path from "path";
import { existsSync, realpathSync, statSync, watch } from "fs";
import type { CliOptions } from "./cliOptions";
import { reportRun } from "./reporting/run";
import { isInside } from "./reporting/path";
import { fromCorePath, toCorePath } from "./api/node";
import { resolvedInputRoot } from "./transpiler";
import { WatchSession } from "./watch";

/**
 * Watch mode: one incremental `WatchSession`, rebuilt on every change under
 * the inputs' common directory. Changes are debounced so an editor's save
 * burst becomes one rebuild.
 */
export async function runWatch(files: string[], options: CliOptions): Promise<void> {
  const session = new WatchSession({
    files,
    outDir: options.output,
    tsConfigFilePath: options.tsconfig ? path.resolve(process.cwd(), options.tsconfig) : undefined,
    ...(options.jsRoot ? { jsRoot: options.jsRoot } : {}),
    ...(options.rootIsDefault ? { rootIsDefault: true } : {}),
    target: options.target,
    ...(options.basePath ? { inputRoot: options.basePath } : {}),
  });
  const report = (label: string, build: Awaited<ReturnType<typeof session.build>>) => {
    // The same report a one-shot run prints, on the first build and on every rebuild.
    reportRun(build, { verbose: options.verbose });
    const failures = build.analysis.generation.length;
    const status = failures > 0 ? `⚠️  ${failures} generation error(s); nothing written` : `wrote ${build.written.length}`;
    console.log(
      `${label}: ${build.files.size} libraries, rebuilt ${build.rebuilt.length} source file(s), ${status} — ${build.timings.total} ms`,
    );
  };
  report("Initial build", await session.build());
  // Warm the incremental path (statement replay, partial link and render) so
  // the first real edit is as fast as later ones; outputs are unchanged.
  await session.build([files[0]]);

  // The inputs' common directory, compared segment by segment: `types` and
  // `types2` share their parent, not `types` (CA-15).
  const root = fromCorePath(resolvedInputRoot(files.map((file) => toCorePath(path.resolve(file)))));
  const pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let running = Promise.resolve();
  const flush = () => {
    const changed = [...pending];
    pending.clear();
    running = running.then(async () => {
      try {
        report(`Rebuilt (${changed.map((file) => path.relative(process.cwd(), file)).join(", ")})`, await session.build(changed));
        watchImports();
        watchLinks();
      } catch (error) {
        console.error("Rebuild failed:", error instanceof Error ? error.message : error);
      }
    });
  };
  const queue = (changedPath: string) => {
    pending.add(changedPath);
    clearTimeout(timer);
    timer = setTimeout(flush, 25);
  };
  // Every link inside the inputs' directory a build has read through.
  const linked = new Set<string>();
  const changedUnder = (directory: string) => (_: unknown, fileName: string | Buffer | null) => {
    // `.ts`, `.mts` and `.cts`: declaration inputs and the files they import.
    if (!fileName) return;
    const changedPath = path.resolve(directory, fileName.toString());
    // Or a package installed, linked or removed: reported as its directory or
    // link alone.
    if (
      !/\.[cm]?ts$/.test(changedPath) &&
      !/(^|[\\/])node_modules([\\/]|$)/.test(fileName.toString()) &&
      !linked.has(changedPath) &&
      !session.readsThrough(changedPath)
    ) return;
    queue(changedPath);
  };
  watch(root, { recursive: true }, changedUnder(root));
  // A file the program imports from outside the inputs' directory (not from
  // `node_modules`) is watched through its own directory (RS-25).
  const outside = new Map<string, ReturnType<typeof watch>>();
  const watchImports = () => {
    for (const file of session.sourceFiles()) {
      const directory = path.dirname(path.resolve(file));
      if (isInside(root, directory) || outside.has(directory)) continue;
      try {
        outside.set(directory, watch(directory, changedUnder(directory)));
      } catch {
        // A directory that vanished: the next build no longer reads from it.
      }
    }
  };
  // Linux has no recursive watch, and Node 22's own does not report that a link
  // was removed or put back, so there each link's directory is watched too. A
  // directory that was removed and made again needs a new watcher, and a link
  // that changed before its watcher existed is queued.
  const linkDirectories = new Map<string, { identity: string; watcher: ReturnType<typeof watch> }>();
  const realRoot = realpathSync(root);
  const watchLinks = () => {
    const current = new Set(session.linkPaths().map((link) => path.resolve(link)));
    for (const link of current) {
      const directory = path.dirname(link);
      if (isInside(root, directory) || isInside(realRoot, directory)) linked.add(link);
    }
    if (process.platform === "darwin" || process.platform === "win32") return;
    for (const directory of new Set([...linked].map((link) => path.dirname(link)))) {
      const stats = statSync(directory, { throwIfNoEntry: false });
      // An inode number alone may be given to the next directory made.
      const identity = stats && `${stats.ino}:${stats.birthtimeMs}`;
      const held = linkDirectories.get(directory);
      if (held?.identity === identity) continue;
      held?.watcher.close();
      linkDirectories.delete(directory);
      if (identity === undefined) continue;
      try {
        linkDirectories.set(directory, { identity, watcher: watch(directory, changedUnder(directory)) });
      } catch {
        // It vanished meanwhile: the next build looks again.
        continue;
      }
      for (const link of linked) {
        if (path.dirname(link) === directory && existsSync(link) !== current.has(link)) queue(link);
      }
    }
  };
  watchImports();
  watchLinks();
  console.log(`Watching ${path.relative(process.cwd(), root) || "."} for changes (Ctrl+C to stop)`);
  await new Promise(() => undefined);
}

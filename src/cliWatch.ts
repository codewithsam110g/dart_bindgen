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
        watchDirectories();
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
  const changedUnder = (directory: string) => (_: unknown, fileName: string | Buffer | null) => {
    // `.ts`, `.mts` and `.cts`: declaration inputs and the files they import.
    if (!fileName) return;
    const changedPath = path.resolve(directory, fileName.toString());
    // Or a package, a linked folder or a folder of imported files that was
    // removed, put back or linked elsewhere: reported as its directory or link
    // alone.
    if (
      !/\.[cm]?ts$/.test(changedPath) &&
      !/(^|[\\/])node_modules([\\/]|$)/.test(fileName.toString()) &&
      !session.readsThrough(changedPath)
    ) return;
    queue(changedPath);
  };
  // A watcher reports a directory that vanished while it was being read, as a
  // package manager's temporary ones do, by an `error` event, and one nobody
  // listens to ends the process. It is a change like any other when the program
  // read something there. What cannot be watched for another reason is said.
  const watched = (directory: string, recursive = false) =>
    watch(directory, { recursive }, changedUnder(directory)).on("error", (error: NodeJS.ErrnoException) => {
      const place = error.path ?? directory;
      // Windows says EPERM of a watched directory that was removed.
      const vanished = ["ENOENT", "ENOTDIR", "EPERM"].includes(error.code ?? "") && !existsSync(place);
      if (!vanished) console.error(`Not watched for changes: ${place} (${error.message})`);
      else if (session.readsThrough(place)) queue(place);
    });
  watched(root, true);
  // What that watch does not report is watched through its own directory: a
  // file the program imports from outside the inputs' directory (RS-25), or
  // through a link that leads out of it, and a link in such a place. Linux has
  // no recursive watch, and Node 22's own does not report that a link was
  // removed or put back, so there every directory on the way to a file or a
  // link is watched. A directory that was removed and made again, or a link to
  // it that leads elsewhere, needs a new watcher.
  const watchers = new Map<string, { identity: string; watcher: ReturnType<typeof watch> }>();
  const realRoot = realpathSync(root);
  const reportsLinks = process.platform === "darwin" || process.platform === "win32";
  const isCovered = (directory: string): boolean => {
    try {
      return isInside(realRoot, realpathSync(directory));
    } catch {
      return false;
    }
  };
  // Links stay in the list once seen: one that is gone may be put back. A link
  // the inputs' directory itself is reached through is not among them.
  const links = new Set<string>();
  const watchDirectories = () => {
    const current = new Set(session.linkPaths().map((link) => path.resolve(link)));
    for (const link of current) if (!isInside(link, root) && !isInside(link, realRoot)) links.add(link);
    const directories = new Set<string>();
    for (const file of session.sourceFiles()) {
      let directory = path.dirname(path.resolve(file));
      if (!isCovered(directory)) directories.add(directory);
      // A folder that leaves or returns is seen from the one it is in.
      if (reportsLinks) continue;
      while ((isInside(root, directory) || isInside(realRoot, directory)) && !directories.has(directory)) {
        directories.add(directory);
        directory = path.dirname(directory);
      }
    }
    for (const link of links) {
      const directory = path.dirname(link);
      if (!reportsLinks || !isCovered(directory)) directories.add(directory);
    }
    for (const directory of new Set([...directories, ...watchers.keys()])) {
      const stats = statSync(directory, { throwIfNoEntry: false });
      // An inode number alone may be given to the next directory made.
      const identity = stats && `${stats.ino}:${stats.birthtimeMs}`;
      const held = watchers.get(directory);
      if (held?.identity === identity) continue;
      held?.watcher.close();
      watchers.delete(directory);
      if (identity === undefined) continue;
      try {
        watchers.set(directory, { identity, watcher: watched(directory) });
      } catch {
        // It vanished meanwhile: the next build looks again.
        continue;
      }
      // A link that changed before its watcher existed is queued.
      for (const link of links) {
        if (path.dirname(link) === directory && existsSync(link) !== current.has(link)) queue(link);
      }
    }
  };
  watchDirectories();
  console.log(`Watching ${path.relative(process.cwd(), root) || "."} for changes (Ctrl+C to stop)`);
  await new Promise(() => undefined);
}

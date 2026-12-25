import path from "path";

/** Whether `file` is `root` itself or lies under it (a `..x` sibling does not). */
export function isInside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative.split(path.sep)[0] !== ".." && !path.isAbsolute(relative);
}

/**
 * A file path as the user should read it: relative to the working directory
 * when it lies inside it, absolute otherwise.
 */
export function displayPath(file: string, cwd: string = process.cwd()): string {
  return file !== cwd && isInside(cwd, file) ? path.relative(cwd, file) : file;
}

/**
 * A log line's paths as the user reads them (I-13). The pipeline words its `-l`
 * lines over core paths — `/` separators everywhere, D-40 — while every other
 * line the CLI prints is native (`displayPath` above), so one diagnostic
 * appeared in two spellings on Windows. A rooted path (`/`, `C:/`,
 * `//server/share/`) is shown natively; a relative spelling the user gave
 * (`def_files/x.d.ts`, `./matter`) is shown as given, which is what 1.1.1
 * showed too. POSIX needs no conversion: its native paths are the core's.
 *
 * A line does not mark where a path ends, and a path may hold spaces: a quoted
 * one is read up to its quote, a file up to its extension, any other path on a
 * drive or a share up to the next colon, comma, bracket or quote.
 */
export function nativePathsInLine(line: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== "win32") return line;
  const native = (path: string) => path.replace(/\//g, "\\");
  // A root, then a character a name can hold: neither the `///` nor the `/>`
  // of a quoted directive is a path.
  const name = String.raw`(?=[^\/\s<>"'|?*:])`;
  const volume = String.raw`(?:[A-Za-z]:\/|\/\/${name})`;
  const file = String.raw`.*?\.(?:[cm]?ts|dart|json)(?=$|[:,)\s"'])`;
  return line.replace(
    new RegExp(
      String.raw`(["'])(${volume}.*?)\1|(^|[\s(])((?:${volume}|\/${name})${file}|${volume}[^:,()"'<>]*|\/${name}\S*)`,
      "g",
    ),
    (_, quote: string | undefined, quoted: string, before: string, path: string) =>
      quote === undefined ? before + native(path) : quote + native(quoted) + quote,
  );
}

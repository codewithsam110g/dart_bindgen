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
 * A log line's path tokens as the user reads them (I-13). The pipeline words
 * its `-l` lines over core paths — `/` separators everywhere, D-40 — while
 * every other line the CLI prints is native (`displayPath` above), so one
 * diagnostic appeared in two spellings on Windows. A token that starts with a
 * root (`/`, `C:/`, `//server/share/`) is shown natively; a relative spelling
 * the user gave (`def_files/x.d.ts`, `./matter`) is shown as given, which is
 * what 1.1.1 showed too. POSIX needs no conversion: its native paths are the
 * core's.
 */
export function nativePathsInLine(line: string): string {
  if (process.platform !== "win32") return line;
  const rooted = (token: string) => token.startsWith("/") || /^[A-Za-z]:\//.test(token);
  return line
    .split(" ")
    .map((token) => (rooted(token) ? token.replace(/\//g, "\\") : token))
    .join(" ");
}

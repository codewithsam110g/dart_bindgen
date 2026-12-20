/**
 * The Dart SDK as this machine can spawn it (I-12): `dart` is not spawnable by
 * name on Windows when it is a `.bat` shim — Node refuses batch files without
 * a shell, and a shell would mangle the arguments the gates pass. Flutter's
 * `bin\dart.bat` shim forwards to the real executable at
 * `<shim dir>\cache\dart-sdk\bin\dart.exe`, so the executable is resolved
 * through PATH: the first directory that holds a `dart.exe` wins, and a
 * directory that holds only the shim resolves it the way the shim itself does.
 *
 * Instruments and tests share it (`test/dart/*`, `test/e2e`, `tools/*`); it is
 * not part of the pipeline (D-13).
 */
import { existsSync } from "fs";
import { delimiter, join } from "path";

let cached: string | undefined;

const NOT_FOUND =
  'No Dart SDK found: "dart" is not on PATH, or it is a `.bat` shim with no Dart SDK ' +
  "beside it. Put the Dart SDK's bin directory on PATH.";

/** PATH directories, as the shell would search them. */
function pathDirectories(): string[] {
  const entry = Object.entries(process.env).find(([name]) => name.toLowerCase() === "path");
  return (entry?.[1] ?? "").split(delimiter).filter((directory) => directory !== "");
}

/**
 * The spawnable `dart`: unchanged on POSIX, where `dart` is an executable or a
 * symlink and the spawn resolves it. Memoised: every gate spawns it many times.
 */
export function dartExecutable(): string {
  if (cached !== undefined) return cached;
  if (process.platform !== "win32") return (cached = "dart");
  let shim: string | undefined;
  for (const directory of pathDirectories()) {
    const executable = join(directory, "dart.exe");
    if (existsSync(executable)) return (cached = executable);
    // Flutter's shim: the real executable sits in `<shim dir>\cache\dart-sdk\bin`,
    // exactly where the shim itself looks for it.
    for (const name of ["dart.bat", "dart.cmd"]) {
      if (!existsSync(join(directory, name))) continue;
      shim ??= directory;
      const flutter = join(directory, "cache", "dart-sdk", "bin", "dart.exe");
      if (existsSync(flutter)) return (cached = flutter);
    }
  }
  throw new Error(shim === undefined ? NOT_FOUND : `${NOT_FOUND} (found the shim ${join(shim, "dart.bat")})`);
}

/**
 * One `dart analyze --format=machine` line as its fields — `SEVERITY|TYPE|CODE|
 * FILE|LINE|COLUMN|LENGTH|MESSAGE` — or `undefined` when the line is not one.
 * On Windows the analyzer escapes the backslashes of the file field
 * (`C:\\dir\\a.dart`, I-14), which made the file unrecognisable to every
 * platform-spelled path rule there: the census files dropped every diagnostic
 * and the real-packages run dropped every line. The escapes are undone here so
 * the fields read the same on every platform.
 */
export function machineFields(line: string): string[] | undefined {
  const fields = line.split("|");
  if (fields.length < 8) return undefined;
  fields[3] = fields[3].replace(/\\\\/g, "\\");
  return fields;
}
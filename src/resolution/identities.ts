/**
 * The identity of a file path within one run (I-09): a declaration file has
 * one canonical identity — its real path, when the file system can resolve
 * symbolic links — while the spelling the user gave still names it in output
 * paths and messages. TypeScript reaches the same file through both spellings
 * (a `/// <reference types>` directive resolves to the real path); without
 * this, the file is registered twice, parsed twice, and its members doubled.
 *
 * Without a `realpath` (the memory file system, a browser) every function is
 * the identity and the behaviour is exactly what it was.
 */
import { dirname, join } from "../paths";

export interface FileIdentities {
  /** The canonical (real) path of `path`; `path` itself when there is no `realpath`. */
  canonicalOf(path: string): string;
  /**
   * The spelling that names `path` to the user:
   * 1. an input's own spelling, when `path` is that input's canonical path;
   * 2. for a file reached only by its real path under a symlinked input's
   *    directory, the path as if reached through that directory;
   * 3. otherwise, through any symlink directory prefix the inputs' spellings
   *    pass (longest recorded first), and failing that the path itself.
   */
  displayOf(path: string): string;
}

/** The directory prefixes of `path`, deepest first excluded: shallowest to deepest. */
function directoryPrefixes(path: string): string[] {
  const prefixes: string[] = [];
  for (let directory = dirname(path); ; directory = dirname(directory)) {
    prefixes.unshift(directory);
    if (directory === dirname(directory)) break;
  }
  return prefixes;
}

/** Only a root directory (`/`, `C:/`) is spelled with a trailing separator. */
function isPrefix(prefix: string, path: string): boolean {
  return (
    path.startsWith(prefix) &&
    (prefix.endsWith("/") || path.length === prefix.length || path[prefix.length] === "/")
  );
}

/** `path`, which lies under `from`, named under `to` instead. */
function rebase(path: string, from: string, to: string): string {
  const rest = path.slice(from.length).replace(/^\//, "");
  return rest === "" ? to : `${to.replace(/\/$/, "")}/${rest}`;
}

/**
 * `inputs`: the spellings the user gave, in any order (they are matched
 * deterministically). `realpath`: the file system's, when it has one.
 * `cache`: a realpath cache the caller may share across calls — a watch
 * session re-categorizes on every build and the answers do not change under
 * it.
 */
export function createFileIdentities(
  inputs: readonly string[],
  realpath: ((path: string) => string) | undefined,
  cache: Map<string, string> = new Map(),
): FileIdentities {
  const canonicalCache = cache;
  /**
   * `realpath`, answered once and cached: the walk below asks for ancestors
   * too, and an answer — a resolved path, the path itself where nothing above
   * it is a symlink, or the path itself where it does not exist — is stable.
   */
  const realpathOf = (target: string): string => {
    const cached = canonicalCache.get(target);
    if (cached !== undefined) return cached;
    const real = realpath!(target);
    canonicalCache.set(target, real);
    return real;
  };
  const canonicalOf = (path: string): string => {
    if (realpath === undefined) return path;
    const direct = realpathOf(path);
    if (direct !== path) return direct;
    // The path resolved to itself: either nothing above it is a symlink, or
    // it no longer exists and the file system cannot resolve it — a watch
    // session canonicalizes every file a change names, including one it
    // deleted, and a deleted file's realpath fails (I-11). In the second case
    // the deepest ancestor that resolves through a symlink still names the
    // file by the identity the project knows it by (D-51): rejoin the
    // segments below it.
    const tail: string[] = [];
    let current = path;
    let resolved: string | undefined;
    for (;;) {
      const parent = dirname(current);
      if (parent === current) break;
      tail.unshift(current.slice(parent.length).replace(/^\//, ""));
      current = parent;
      const real = realpathOf(current);
      if (real !== current) {
        resolved = real;
        break;
      }
    }
    const canonical = resolved === undefined ? path : join(resolved, ...tail);
    canonicalCache.set(path, canonical);
    return canonical;
  };

  // Rule 1 and the rule-2 directories, in the inputs' sorted order: the first
  // spelling of one canonical path wins, deterministically.
  const userOfCanonical = new Map<string, string>();
  const inputDirectories: [string, string][] = [];
  // Rule 3: every directory prefix of an input's spelling that resolves
  // through a symlink, as canonical prefix → user prefix.
  const symlinkPrefixes: [string, string][] = [];
  for (const user of [...inputs].sort()) {
    const canonical = canonicalOf(user);
    if (!userOfCanonical.has(canonical)) {
      userOfCanonical.set(canonical, user);
      inputDirectories.push([dirname(canonical), dirname(user)]);
    }
    if (realpath === undefined) continue;
    for (const prefix of directoryPrefixes(user)) {
      const real = canonicalOf(prefix);
      if (real !== prefix) symlinkPrefixes.push([real, prefix]);
    }
  }

  const displayOf = (path: string): string => {
    const user = userOfCanonical.get(path);
    if (user !== undefined) return user;
    if (realpath === undefined) return path;
    for (const [real, user] of inputDirectories) {
      if (isPrefix(real, path) && real !== path) return rebase(path, real, user);
    }
    let best: [string, string] | undefined;
    for (const record of symlinkPrefixes) {
      if (isPrefix(record[0], path) && (best === undefined || record[0].length > best[0].length)) best = record;
    }
    return best === undefined ? path : rebase(path, best[0], best[1]);
  };

  return { canonicalOf, displayOf };
}

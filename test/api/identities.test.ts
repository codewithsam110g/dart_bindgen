import { describe, expect, test } from "vitest";
import { createFileIdentities } from "../../src/resolution/identities";

/**
 * The identity of a file path within one run (I-09): one canonical identity
 * per file — its real path when the file system resolves symbolic links —
 * while the spelling the user gave names it in output paths and messages.
 * The integration tests (`test/api/symlinks.test.ts`, the watch differential)
 * pin the behaviour through the pipeline; these pin the rules' boundaries.
 */

describe("createFileIdentities", () => {
  test("without a realpath every function is the identity", () => {
    const ids = createFileIdentities(["/p/a.d.ts"], undefined);
    expect(ids.canonicalOf("/p/a.d.ts")).toBe("/p/a.d.ts");
    expect(ids.displayOf("/p/a.d.ts")).toBe("/p/a.d.ts");
    expect(ids.displayOf("/elsewhere/b.d.ts")).toBe("/elsewhere/b.d.ts");
  });

  test("an input's canonical path is named by the user's spelling, idempotently", () => {
    const real = (p: string) => (p === "/link/a.d.ts" ? "/real/target/a.d.ts" : p);
    const ids = createFileIdentities(["/link/a.d.ts"], real);
    expect(ids.canonicalOf("/link/a.d.ts")).toBe("/real/target/a.d.ts");
    const shown = ids.displayOf("/real/target/a.d.ts");
    expect(shown).toBe("/link/a.d.ts");
    expect(ids.displayOf(shown)).toBe("/link/a.d.ts");
  });

  test("a file under a symlinked input's real directory displays through that directory", () => {
    const real = (p: string) => (p.startsWith("/link/") ? `/real/target/${p.slice("/link/".length)}` : p);
    const ids = createFileIdentities(["/link/pkg/a.d.ts"], real);
    // The phaser shape: the sibling the program reaches only by its real path.
    expect(ids.displayOf("/real/target/pkg/matter.d.ts")).toBe("/link/pkg/matter.d.ts");
    expect(ids.displayOf("/real/target/pkg/sub/m.d.ts")).toBe("/link/pkg/sub/m.d.ts");
    // The input itself is rule 1, not rule 2.
    expect(ids.displayOf("/real/target/pkg/a.d.ts")).toBe("/link/pkg/a.d.ts");
  });

  test("rule 2 wins over the symlink-prefix records (the pnpm shape)", () => {
    // `node_modules/pkg` is a symlink into the store; a file of the package
    // reached by its real path displays through the link the user gave.
    const real = (p: string) =>
      p === "/proj/node_modules/pkg" || p.startsWith("/proj/node_modules/pkg/")
        ? `/proj/node_modules/.pnpm/pkg@1/node_modules/pkg${p.slice("/proj/node_modules/pkg".length)}`
        : p;
    const ids = createFileIdentities(["/proj/node_modules/pkg/index.d.ts"], real);
    expect(ids.displayOf("/proj/node_modules/.pnpm/pkg@1/node_modules/pkg/matter.d.ts")).toBe(
      "/proj/node_modules/pkg/matter.d.ts",
    );
  });

  test("a real path outside every input directory keeps the recorded symlink prefix", () => {
    // `/tmp` is a symlink to `/private/tmp`: the npm-layout case, where a
    // dependency (a sibling package, say) sits outside the input's directory
    // but under the same link — rule 3, the prefix record.
    const real = (p: string) => (p === "/tmp" || p.startsWith("/tmp/") ? `/private/tmp${p.slice(4)}` : p);
    const ids = createFileIdentities(["/tmp/proj/lib.d.ts"], real);
    expect(ids.displayOf("/private/tmp/other/x.d.ts")).toBe("/tmp/other/x.d.ts");
    expect(ids.displayOf("/elsewhere/x.d.ts")).toBe("/elsewhere/x.d.ts");
  });

  test("the longest recorded prefix wins, and matches only at a segment boundary", () => {
    const real = (p: string) => {
      if (p === "/tmp/proj") return "/other/proj-real";
      if (p.startsWith("/tmp/proj/")) return `/other/proj-real${p.slice("/tmp/proj".length)}`;
      if (p === "/tmp" || p.startsWith("/tmp/")) return `/private/tmp${p.slice(4)}`;
      return p;
    };
    const ids = createFileIdentities(["/tmp/proj/lib.d.ts"], real);
    // Rule 2 decides inside the project's real directory …
    expect(ids.displayOf("/other/proj-real/sub/x.d.ts")).toBe("/tmp/proj/sub/x.d.ts");
    // … and the /tmp record decides outside it.
    expect(ids.displayOf("/private/tmp/elsewhere/x.d.ts")).toBe("/tmp/elsewhere/x.d.ts");
    // A same-named-but-not-nested real directory is not under a record.
    expect(ids.displayOf("/other/proj-realized/x.d.ts")).toBe("/other/proj-realized/x.d.ts");
  });

  test("one file given under two spellings: the first sorted spelling names it", () => {
    const real = (p: string) => (p.startsWith("/link/") ? `/real/target/${p.slice("/link/".length)}` : p);
    const ids = createFileIdentities(["/link/a.d.ts", "/real/target/a.d.ts"], real);
    expect(ids.canonicalOf("/link/a.d.ts")).toBe("/real/target/a.d.ts");
    expect(ids.canonicalOf("/real/target/a.d.ts")).toBe("/real/target/a.d.ts");
    expect(ids.displayOf("/real/target/a.d.ts")).toBe("/link/a.d.ts");
  });
});

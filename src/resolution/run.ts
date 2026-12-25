/**
 * Module resolution for one run: the ts-morph project over the supplied file
 * system, the categorized file maps and the fallback records the resolution
 * host emits. Core-safe (D-40): it reads files only through a `FileSystem`,
 * prints only through a `LogSink` and knows no current directory.
 */
import * as ts from "ts-morph";
import type { FileSystem, LogSink } from "@/api/types";
import { toTsHost } from "@/api/tsHost";
import { TranspileException } from "@/errors";
import { dirname, join, resolve, rootOf } from "@/paths";
import { resolutionDetails, resolutionSummary } from "@/reporting/format";
import { isStdlibFile } from "./stdlib";
import { ModuleFallbackResolution, ModuleResolutionIssue, ResolutionReport } from "./types";
import {
  createDeclarationResolutionHost,
  DeclarationResolutionHost,
  ModuleFallbackAmbiguity,
} from "./moduleHost";
import { createFileIdentities, FileIdentities } from "./identities";

/**
 * Root that output paths are made relative to.
 *
 * Uses the longest common ancestor of all resolved input files so sibling
 * source trees remain distinct under the output directory (`R-03`).
 */
export function resolvedInputRoot(inputFiles: readonly string[]): string {
  const directories = inputFiles.map((file) => resolve(dirname(file)));
  if (directories.length === 0) return ".";

  const roots = new Set(directories.map((directory) => rootOf(directory)));
  if (roots.size !== 1) {
    throw new TranspileException(
      "Input files do not share a filesystem root",
      "NO_COMMON_INPUT_ROOT",
    );
  }

  const root = [...roots][0];
  const parts = directories.map((directory) => directory.substring(root.length).split("/").filter(Boolean));
  const common: string[] = [];
  for (let index = 0; index < Math.min(...parts.map((value) => value.length)); index++) {
    const segment = parts[0][index];
    if (parts.every((value) => value[index] === segment)) common.push(segment);
    else break;
  }
  return join(root, ...common);
}

/**
 * Normalize a file path to use forward slashes (POSIX style): ts-morph always
 * does, and a path from outside the core may not.
 */
function toForwardSlash(p: string): string {
  return p.split("\\").join("/");
}

/**
 * Resolution lookups the compiler exposes at runtime but omits from its
 * public typings; they answer with the program's own resolution results: what
 * a module specifier or a reference directive resolved to, however it is
 * spelled. Reading them instead of re-deriving file names is what makes a
 * reference count as unresolved only when the compiler itself could not
 * resolve it (I-10).
 */
interface CompilerResolutionResults extends ts.ts.Program {
  getResolvedModuleFromModuleSpecifier(
    specifier: ts.ts.StringLiteralLike,
    sourceFile: ts.ts.SourceFile,
  ): { resolvedModule?: { resolvedFileName: string } } | undefined;
  getSourceFileFromReference(
    sourceFile: ts.ts.SourceFile,
    reference: ts.ts.FileReference,
  ): ts.ts.SourceFile | undefined;
  getResolvedTypeReferenceDirectiveFromTypeReferenceDirective(
    reference: ts.ts.FileReference,
    sourceFile: ts.ts.SourceFile,
  ): { resolvedTypeReferenceDirective?: { resolvedFileName?: string } } | undefined;
}

/**
 * Module resolution state for exactly one analysis run: the project, the
 * categorized file maps and the fallback records the resolution host emits.
 * Constructed per call and discarded with it.
 */
export class ResolutionRun {
  public readonly project: ts.Project;
  public readonly inputFiles = new Map<string, ts.SourceFile>();
  public readonly packageDepFiles = new Map<string, ts.SourceFile>();
  /**
   * Host library files are recorded by name only: dartify never parses them,
   * so materializing ts-morph wrappers for ~50 lib files was waste (`R-05`).
   */
  public readonly stdlibFiles = new Set<string>();
  private readonly moduleFallbacks: ModuleFallbackResolution[] = [];
  private resolutionHost: DeclarationResolutionHost | undefined;
  private readonly expandInputs: ((entries: readonly string[]) => string[]) | undefined;
  private readonly moduleFallbackAmbiguities: ModuleFallbackAmbiguity[] = [];
  private readonly realpath: ((path: string) => string) | undefined;
  /** realpath answers, shared by every identity map of the run (I-09). */
  private readonly canonicalCache = new Map<string, string>();
  /**
   * The identity of every file of the run (I-09): its canonical (real) path
   * names it, the spelling the user gave displays it. Rebuilt on every
   * categorization from the entries actually loaded, so a watch session whose
   * entries are patterns records the files the patterns matched.
   */
  private identities: FileIdentities;

  constructor(
    private readonly files: readonly string[],
    options: {
      fileSystem: FileSystem;
      tsConfigFilePath?: string;
      /**
       * Turns the entries of `files` into the files to load, on every build.
       * Only the Node-bound watch session and test facade pass one (their
       * entries may be glob patterns); the public pipeline names files.
       */
      expandInputs?: (entries: readonly string[]) => string[];
    },
  ) {
    this.expandInputs = options.expandInputs;
    const fileSystemOption = options.fileSystem;
    this.realpath =
      fileSystemOption.realpath === undefined
        ? undefined
        : (path: string) => fileSystemOption.realpath!(path);
    this.identities = createFileIdentities(
      files.map((file) => toForwardSlash(resolve(file))),
      this.realpath,
      this.canonicalCache,
    );
    // One host for every file system: memory and disk share the project
    // configuration and the module resolution below.
    const fileSystem = toTsHost(options.fileSystem);
    if (options.tsConfigFilePath) {
      this.project = new ts.Project({
        tsConfigFilePath: options.tsConfigFilePath,
        skipAddingFilesFromTsConfig: true,
        fileSystem,
        compilerOptions: {
          types: [],
        },
      });
    } else {
      this.project = new ts.Project({
        fileSystem,
        compilerOptions: {
          target: ts.ts.ScriptTarget.ES2020,
          module: ts.ts.ModuleKind.ESNext,
          moduleResolution: ts.ts.ModuleResolutionKind.Bundler,
          types: [],
          skipLibCheck: true,
          noEmit: true,
        },
        resolutionHost: (this.resolutionHost = createDeclarationResolutionHost(
          // The canonical spelling: a fallback resolves what the compiler
          // will load, which reaches every file by its real path (I-09).
          files.map((file) => this.identities.canonicalOf(toForwardSlash(resolve(file)))),
          {
            resolved: (fallback) => this.moduleFallbacks.push(fallback),
            ambiguous: (ambiguity) =>
              this.moduleFallbackAmbiguities.push(ambiguity),
          },
        )),
      });
    }
  }

  /**
   * The canonical identity of `path` (its real path when the file system can
   * resolve symbolic links, the path itself otherwise), and the spelling that
   * names it to the user (I-09). The watch session canonicalizes changed
   * files with the first; reports and output paths use the second. Both are
   * plain functions: they are handed to other phases as values.
   */
  public readonly canonicalOf = (path: string): string =>
    this.identities.canonicalOf(toForwardSlash(path));

  public readonly displayOf = (path: string): string =>
    this.identities.displayOf(toForwardSlash(path));

  /**
   * Forgets every module lookup, found or not, so the next resolution looks
   * at the file system again: a watch session calls it when files were
   * created or deleted (DAR-016).
   */
  public invalidateResolutions(): void {
    this.resolutionHost?.invalidate();
    // A path that did not exist may now be, or pass through, a link.
    this.canonicalCache.clear();
  }

  /**
   * Add input files to the project, resolve all transitive dependencies,
   * and categorize every resolved file into input / packageDep / stdlib.
   */
  /**
   * Removes project files no input reaches through imports, re-exports,
   * module augmentations or reference directives, using the compiler's own
   * resolution. Returns whether anything was removed.
   */
  private pruneUnreachable(inputs: readonly ts.SourceFile[]): boolean {
    const program = this.project.getProgram().compilerObject as CompilerResolutionResults;
    const reachable = new Set<string>();
    const queue = inputs.map((input) => String(input.getFilePath()));
    while (queue.length > 0) {
      const fileName = queue.pop()!;
      if (reachable.has(fileName)) continue;
      reachable.add(fileName);
      const sourceFile = program.getSourceFile(fileName);
      if (!sourceFile) continue;
      const compiled = sourceFile as ts.ts.SourceFile & {
        imports?: readonly ts.ts.Node[];
        moduleAugmentations?: readonly ts.ts.Node[];
      };
      for (const specifier of [...(compiled.imports ?? []), ...(compiled.moduleAugmentations ?? [])]) {
        if (!ts.ts.isStringLiteralLike(specifier)) continue;
        const target = program.getResolvedModuleFromModuleSpecifier(specifier, sourceFile)
          ?.resolvedModule?.resolvedFileName;
        if (target) queue.push(target);
      }
      for (const reference of sourceFile.referencedFiles) {
        const target = program.getSourceFileFromReference(sourceFile, reference)?.fileName;
        if (target) queue.push(target);
      }
      for (const reference of sourceFile.typeReferenceDirectives) {
        const target = program.getResolvedTypeReferenceDirectiveFromTypeReferenceDirective(
          reference,
          sourceFile,
        )?.resolvedTypeReferenceDirective?.resolvedFileName;
        if (target) queue.push(target);
      }
    }
    let removed = false;
    for (const sourceFile of this.project.getSourceFiles()) {
      if (reachable.has(String(sourceFile.getFilePath()))) continue;
      this.project.removeSourceFile(sourceFile);
      removed = true;
    }
    return removed;
  }

  /**
   * Re-entrant: a watch session calls it again after refreshing changed files,
   * and the project's program is rebuilt incrementally.
   */
  public resolveAndCategorize(): void {
    this.inputFiles.clear();
    this.packageDepFiles.clear();
    this.stdlibFiles.clear();
    // Named files, never patterns: a path with glob characters in it is a
    // path. One that has vanished (a watch session) is skipped, as a pattern
    // that matches nothing is.
    const entries = (this.expandInputs ? this.expandInputs(this.files) : this.files).map((file) =>
      toForwardSlash(file),
    );
    // The identity map records the spellings actually loaded (I-09).
    this.identities = createFileIdentities(entries, this.realpath, this.canonicalCache);
    // Every file is added by its canonical (real) path: TypeScript resolves a
    // reference or an import to the real path too, so the program holds one
    // entry per file however the user spelled it, and the file is read once.
    const addedSourceFiles = entries.flatMap((file) => {
      const sourceFile = this.project.addSourceFileAtPathIfExists(this.identities.canonicalOf(file));
      return sourceFile ? [sourceFile] : [];
    });
    this.project.resolveSourceFileDependencies();
    // A long-lived project (watch mode) keeps every file it ever loaded as a
    // root; drop the ones the inputs no longer reach, so the program is the
    // one a cold compilation would build. A no-op on a fresh project.
    if (this.pruneUnreachable(addedSourceFiles)) this.project.resolveSourceFileDependencies();

    // project.getSourceFiles() only returns explicitly added files.
    // The TS program's getSourceFiles() returns ALL resolved files including
    // @types/ packages resolved via /// <reference types> and import statements.
    const allProgramFiles = this.project
      .getProgram()
      .compilerObject.getSourceFiles()
      .slice()
      .sort((a, b) => a.fileName.localeCompare(b.fileName));
    const inputSet = new Set(
      addedSourceFiles.map((sourceFile) =>
        toForwardSlash(sourceFile.getFilePath()),
      ),
    );

    for (const sf of allProgramFiles) {
      const fileName = toForwardSlash(sf.fileName);
      if (!inputSet.has(fileName) && isStdlibFile(fileName)) {
        this.stdlibFiles.add(fileName);
        continue;
      }
      const morphSf =
        this.project.getSourceFile(sf.fileName) ??
        this.project.addSourceFileAtPath(sf.fileName);
      if (inputSet.has(fileName)) {
        this.inputFiles.set(fileName, morphSf);
      } else {
        this.packageDepFiles.set(fileName, morphSf);
      }
    }
  }

  /**
   * Print a categorized summary of all resolved source files, each named by
   * the spelling the user gave where there is one (I-09).
   */
  public printResolutionSummary(log: LogSink): void {
    for (const line of resolutionSummary(
      {
        inputFiles: [...this.inputFiles.keys()].map((file) => this.displayOf(file)),
        packageDependencies: [...this.packageDepFiles.keys()].map((file) => this.displayOf(file)),
        stdlibFiles: [...this.stdlibFiles.keys()].map((file) => this.displayOf(file)),
      },
      this.files.length,
    )) {
      log(line, "info");
    }
  }

  private readonly issueCache = new Map<string, ModuleResolutionIssue[]>();

  /**
   * Scan source files for unresolved references. A reference is unresolved
   * only when the compiler itself could not resolve it: the two directive
   * kinds are answered by the program's own resolution results, which know
   * every specifier form (extensionless targets, directory indexes, `.js`
   * specifiers) without re-deriving file names here, and every module
   * reference is resolved by the compiler's module resolution and counts as
   * resolved only when its file is part of the compilation. Files in
   * `reuse` (unchanged since the last scan, in a watch session) keep their
   * cached issues.
   */
  private detectUnresolvedDeps(reuse?: ReadonlySet<string>): ModuleResolutionIssue[] {
    const program = this.project.getProgram().compilerObject as CompilerResolutionResults;
    const unresolvedRefs: ModuleResolutionIssue[] = [];
    const ambiguities = new Map(
      this.moduleFallbackAmbiguities.map((item) => [
        `${item.file}\u0000${item.specifier}`,
        item.candidates,
      ]),
    );
    // Only the run's files are scanned: the standard-library files the
    // program holds are not in the project and carry no run references.
    const projectFiles = new Set(
      this.project.getSourceFiles().map((file) => toForwardSlash(file.getFilePath())),
    );
    // A module specifier counts as resolved only when the compiler's module
    // resolution found a file that is part of the compilation: a package
    // whose typings are an ambient `declare module` resolves, while a
    // specifier resolving to a file outside the compilation — a `.js` shader
    // module under a declaration-only program, for one — stays reported.
    const compilation = new Set(
      program.getSourceFiles().map((file) => toForwardSlash(file.fileName)),
    );
    const resolvedIntoCompilation = (
      specifier: ts.ts.StringLiteralLike,
      file: ts.ts.SourceFile,
    ): boolean => {
      const resolved = program.getResolvedModuleFromModuleSpecifier(specifier, file)
        ?.resolvedModule?.resolvedFileName;
      return resolved !== undefined && compilation.has(toForwardSlash(resolved));
    };

    for (const sourceFile of program.getSourceFiles()) {
      const cacheKey = toForwardSlash(sourceFile.fileName);
      if (!projectFiles.has(cacheKey)) continue;
      const cached = reuse?.has(cacheKey) ? this.issueCache.get(cacheKey) : undefined;
      if (cached) {
        unresolvedRefs.push(...cached);
        continue;
      }
      const firstIssue = unresolvedRefs.length;
      // A module reference is reported only when the compiler did not resolve
      // it into a file that is part of the compilation.
      const reportUnresolved = (specifier: ts.ts.StringLiteralLike, kind: "import" | "export") => {
        if (resolvedIntoCompilation(specifier, sourceFile)) return;
        const candidates = ambiguities.get(`${cacheKey}\u0000${specifier.text}`);
        unresolvedRefs.push({
          file: cacheKey,
          specifier: specifier.text,
          kind,
          reason: candidates ? "ambiguousExplicitInput" : "notFound",
          candidates,
        });
      };
      for (const reference of sourceFile.referencedFiles) {
        if (!program.getSourceFileFromReference(sourceFile, reference)) {
          unresolvedRefs.push({
            file: cacheKey,
            specifier: reference.fileName,
            kind: "path",
            reason: "notFound",
          });
        }
      }

      for (const reference of sourceFile.typeReferenceDirectives) {
        const resolved = program
          .getResolvedTypeReferenceDirectiveFromTypeReferenceDirective(reference, sourceFile)
          ?.resolvedTypeReferenceDirective;
        if (!resolved?.resolvedFileName) {
          unresolvedRefs.push({
            file: cacheKey,
            specifier: reference.fileName,
            kind: "types",
            reason: "notFound",
          });
        }
      }

      // Import and export declarations: the top-level statements, the forms
      // the report has always covered, judged by the compiler's module
      // resolution (above).
      for (const statement of sourceFile.statements) {
        if (
          ts.ts.isImportDeclaration(statement) &&
          ts.ts.isStringLiteralLike(statement.moduleSpecifier)
        ) {
          reportUnresolved(statement.moduleSpecifier, "import");
        } else if (
          ts.ts.isExportDeclaration(statement) &&
          statement.moduleSpecifier &&
          ts.ts.isStringLiteralLike(statement.moduleSpecifier)
        ) {
          reportUnresolved(statement.moduleSpecifier, "export");
        }
      }
      // `import x = require(…)` and `import("…")` type nodes sit wherever a
      // declaration does: a module block holds an `import =`, and an
      // `import("…")` type sits in type positions, so the walk covers the
      // whole file for these two forms.
      const visit = (node: ts.ts.Node) => {
        if (
          ts.ts.isImportEqualsDeclaration(node) &&
          ts.ts.isExternalModuleReference(node.moduleReference) &&
          ts.ts.isStringLiteralLike(node.moduleReference.expression)
        ) {
          reportUnresolved(node.moduleReference.expression, "import");
        } else if (
          ts.ts.isImportTypeNode(node) &&
          ts.ts.isLiteralTypeNode(node.argument) &&
          ts.ts.isStringLiteralLike(node.argument.literal)
        ) {
          // The argument of `import("…")` is a literal type wrapping the string.
          reportUnresolved(node.argument.literal, "import");
        }
        ts.ts.forEachChild(node, visit);
      };
      ts.ts.forEachChild(sourceFile, visit);
      this.issueCache.set(cacheKey, unresolvedRefs.slice(firstIssue));
    }

    return unresolvedRefs.sort((a, b) =>
      `${a.file}\u0000${a.kind}\u0000${a.specifier}`.localeCompare(
        `${b.file}\u0000${b.kind}\u0000${b.specifier}`,
      ),
    );
  }

  /**
   * The run's resolution report. Files are keyed by their canonical identity
   * internally; the report names them by the spelling the user gave where
   * there is one (I-09), because this is what `-l` prints and what a caller
   * reads.
   */
  public buildResolutionReport(reuse?: ReadonlySet<string>): ResolutionReport {
    const display = (path: string): string => this.displayOf(path);
    const fallbacks = [
      ...new Map(
        this.moduleFallbacks.map((fallback) => [
          `${fallback.file}\u0000${fallback.specifier}\u0000${fallback.resolvedFile}`,
          fallback,
        ]),
      ).values(),
    ]
      .sort((a, b) =>
        `${a.file}\u0000${a.specifier}`.localeCompare(
          `${b.file}\u0000${b.specifier}`,
        ),
      )
      .map((fallback) => ({
        ...fallback,
        file: display(fallback.file),
        resolvedFile: display(fallback.resolvedFile),
      }));

    return {
      inputFiles: [...this.inputFiles.keys()].sort().map(display),
      packageDependencies: [...this.packageDepFiles.keys()].sort().map(display),
      stdlibFiles: [...this.stdlibFiles.keys()].sort().map(display),
      unresolved: this.detectUnresolvedDeps(reuse).map((issue) => ({
        ...issue,
        file: display(issue.file),
        ...(issue.candidates
          ? { candidates: issue.candidates.map(display) }
          : {}),
      })),
      fallbacks,
    };
  }

  public printResolutionDetails(report: ResolutionReport, log: LogSink): void {
    for (const line of resolutionDetails(report)) log(line, "info");
  }
}

import { legalDartName } from "@engine/semantic/keywords";
import { SymbolFacet } from "@/symbol";
import { IRClass } from "@ir/class";
import { IRDeclKind } from "@ir/declaration";
import { IREnum, IREnumMember } from "@ir/enum";
import { IRFunction } from "@ir/function";
import {
  IRGetAccessor,
  IRIndexSignatures,
  IRInterface,
  IRMethod,
  IRProperties,
  IRSetAccessor,
} from "@ir/interface";
import { IRBindingName } from "@ir/node";
import { IRConstructSignature, IRParameter, IRTypeParam } from "@ir/signature";
import { IRType, TypeKind } from "@ir/type";
import { IRTypeAlias } from "@ir/typealias";
import { IRVariable } from "@ir/variable";
import { LibraryPlan } from "./library";
import { enumValueType } from "./program";
import { forEachIRTypeIn } from "@ir/visit";
import { isCallableOnly, typedefCycle } from "./typedefs";
import { aliasUnionDisplay, isPlatformType } from "./types";
import { BROWSER_TYPES } from "./browserTypes";
import { codeSpan, commentLines, dartDocLines, dartString } from "./text";
import {
  AdoptedTypeParam,
  constructorTypeParameter,
  core as coreName,
  dateSupport,
  EmitContext,
  emitType,
  emittedArguments,
  emitTypeParams,
  NominalTypes,
  GENERATED_LIBRARY,
  isDynamicLike,
  keptBoundText,
  listElementOf,
  plainText,
  REST_ARITY,
  restElement,
  sdkMapping,
  substituteTypeParameters,
  typeAdmitsNull,
  withRawSubstitution,
  withSubstitution,
  withTypeParams,
} from "./types";

/** A backend-level fact about one declaration, returned with its code. */
export interface EmitDiagnostic {
  code:
    | "ANONYMOUS_DEFAULT_NOT_BOUND"
    | "AUGMENTATION_MEMBER_UNSUPPORTED"
    | "CONSTRUCT_SIGNATURE_UNSUPPORTED"
    | "CONSTRUCTOR_TYPE_PARAMETER_DEGRADED"
    | "CONST_ENUM_MEMBER_WITHOUT_VALUE"
    | "BOUND_WIDENED"
    | "HERITAGE_CYCLE"
    | "HERITAGE_DROPPED"
    | "HERITAGE_DUPLICATE"
    | "HERITAGE_GENERIC_CONFLICT"
    | "HERITAGE_KIND_CONFLICT"
    | "HERITAGE_MEMBER_CONFLICT"
    | "HERITAGE_OVERLAP"
    | "HERITAGE_SHAPE_DROPPED"
    | "MEMBER_KIND_CONFLICT"
    | "NATIVE_NAME_CONFLICT";
  name: string;
  message: string;
}

export interface EmittedDeclaration {
  lines: string[];
  diagnostics: EmitDiagnostic[];
}

// ---------------------------------------------------------------------------
// Names

export function dartName(binding: IRBindingName): string {
  return binding.dartName ?? binding.name;
}

export function jsName(binding: IRBindingName): string {
  return binding.jsName ?? binding.name;
}

/**
 * A computed key (`[Symbol.iterator]`): read from the name as written, because
 * `jsName` is the decoded key, and `"[x]"` is an ordinary property named `[x]`.
 */
function isComputed(binding: IRBindingName): boolean {
  return binding.name.startsWith("[") && binding.name.endsWith("]");
}

/**
 * What the declaration emitters have decided about one program. It belongs to that render's `ProgramIndex`, so two
 * runs share nothing and none outlives its program (D-20); a watch session reuses the IR of files that did not
 * change, and what is decided here (a rename depends on a superclass in another file) may have.
 */
interface ProgramFacts {
  /** The FQN of every class or interface a heritage type resolved to, to key per-declaration decisions. */
  fqns: WeakMap<object, string>;
  /** The supertypes each declaration keeps (`keptHeritage`), and the declarations being decided. */
  kept: Map<IRClass | IRInterface, KeptHeritage>;
  deciding: Set<IRClass | IRInterface>;
  /** Members emitted under a name of their own (`JS$name`, D-48 rule 1), because a supertype or a sibling has theirs. */
  renamed: WeakMap<object, string>;
}

const FACTS = new WeakMap<EmitContext["index"], ProgramFacts>();

function factsOf(index: EmitContext["index"]): ProgramFacts {
  let facts = FACTS.get(index);
  if (!facts) FACTS.set(index, (facts = { fqns: new WeakMap(), kept: new Map(), deciding: new Set(), renamed: new WeakMap() }));
  return facts;
}

type Member = IRBindingName & { isStatic?: boolean };

/**
 * The Dart name of a class member. An instance member named `dynamic` is `JS$dynamic`, as other names Dart
 * reserves are (D-48 rule 10): in the class body its name would answer for the type `dynamic`.
 */
function memberName(binding: Member, index: EmitContext["index"]): string {
  const renamed = factsOf(index).renamed.get(binding);
  if (renamed !== undefined) return renamed;
  const name = dartName(binding);
  return name === "dynamic" && !binding.isStatic ? "JS$dynamic" : name;
}

function isRenamed(binding: Member, index: EmitContext["index"]): boolean {
  return memberName(binding, index) !== jsName(binding);
}

/**
 * Whether a member is one of the class's own in Dart: what a subclass inherits, overrides or conflicts with. A
 * renamed member is in the class's extension, and a computed one is a comment.
 */
function inClassBody(binding: Member, index: EmitContext["index"]): boolean {
  return !binding.isStatic && !isComputed(binding) && !isRenamed(binding, index);
}

/**
 * Static members lowered to top-level `Owner_member` bindings: renamed ones,
 * and ones that collide with an inherited instance member, which Dart forbids
 * (`CONFLICTING_STATIC_AND_INSTANCE`).
 */
function isTopLevelStatic(
  member: IRBindingName & { isStatic: boolean },
  options: MemberOptions,
): boolean {
  if (!member.isStatic) return false;
  return isRenamed(member, options.context.index) || options.inherited.has(jsName(member));
}

/**
 * Whether `package:js` reads `@JS("<key>")` on an instance member as that key.
 * Verified under dart2js for getters, setters and methods: every string works
 * (spaces, quotes, `$`, line terminators, NUL, lone surrogates, `-`, `/`, `[`
 * and the rest) except three. A key containing `.` is a nested path
 * (`o["a"]["b"]`, and `.a` is `o[""]["a"]`); a key containing `,` is cut at the
 * comma (`a,b` reads `o["a"]`); the empty key reads the member's Dart name.
 * Those bind through `js_util` (HD-26).
 */
export function isInstanceKey(key: string): boolean {
  return key !== "" && !key.includes(".") && !key.includes(",");
}

/**
 * Whether a key is one segment of a dotted `@JS` path dart2js compiles as
 * written: a plain identifier name. A static or enum member of any other name
 * (`light-blue`, `16`, `q"t`, `a.b`) crashes the compiler as a path and is
 * bound through `js_util` (HD-26).
 */
export function isPathSegment(key: string): boolean {
  return /^[A-Za-z_$][\w$]*$/.test(key);
}

/**
 * Whether the member is bound through `js_util`: its key cannot be an `@JS` name
 * or path segment (HD-26), or it is a static of an owner whose own path cannot
 * be an `@JS` path (HD-27), so no `@JS` string can name it.
 */
function needsJsUtil(member: IRBindingName & { isStatic: boolean }, options: MemberOptions): boolean {
  if (member.isStatic) return options.staticsViaJsUtil === true || !isPathSegment(jsName(member));
  return !isInstanceKey(jsName(member));
}

/** `a`, `a.b`: a specifier JavaScript can address as a property path. */
export function isJsPropertyPath(specifier: string): boolean {
  return /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(specifier);
}

/**
 * The JavaScript object path of a top-level facet, as segments: an export name
 * is one segment whatever it holds (`"a.b"` is the key `a.b`), which a dotted
 * string cannot say (HD-27).
 *
 * Under a root the path an input file exports the declaration under decides
 * (HD-17); a declaration none exports keeps `<root>.<local name>`. Without a
 * root a module's declarations bind bare globals — except an ambient module
 * whose specifier is itself a valid path (`h3`), which prefixes it as before;
 * any other specifier (`@scope/pkg`) cannot appear in an `@JS` string
 * (dart2js crashes on it), so those bind bare globals too (HD-20).
 */
export function jsSegments(facet: SymbolFacet, context?: EmitContext): readonly string[] {
  if (context?.segmentsOverride) return context.segmentsOverride;
  const routed = context?.currentFQN ? context.routes?.routed(context.currentFQN) : undefined;
  if (routed) return routed;

  const scopes = facet.origin.scopes;
  // A module that declares `export as namespace L` is reached at runtime
  // through the global `L` (UMD), so its declarations bind `L.<name>`
  // (`E-42`). `declare global` declarations stay global.
  const isGlobal = scopes.some((scope) => scope.kind === "global");
  const isAmbientModule = scopes[0]?.kind === "externalModule";
  const root = isGlobal ? undefined : isAmbientModule || facet.origin.fileIsModule ? context?.jsRoot : undefined;
  const segments = scopes.flatMap((scope) => {
    if (scope.kind === "global") return [];
    if (scope.kind === "namespace") return scope.jsSegments;
    return root === undefined && isJsPropertyPath(scope.specifier) ? scope.specifier.split(".") : [];
  });
  return [...(root ? root.split(".") : []), ...segments, jsName(facet.ir)];
}

/** The dotted path a declaration binds, for every path whose segments are all identifiers (`jsSegments` says the rest). */
export function jsPath(facet: SymbolFacet, context?: EmitContext): string {
  return jsSegments(facet, context).join(".");
}

/**
 * Whether `package:js` can bind a path as an `@JS` string: every segment is
 * an identifier name. Any other (`Root.simple-alias`, `Root.a.b` for the key
 * `a.b`) is reached through `js_util` (HD-27).
 */
export function isExpressiblePath(segments: readonly string[]): boolean {
  return segments.every(isPathSegment);
}

/**
 * The `@JS` path of a class whose real path `package:js` cannot express
 * (HD-27): the path its declaration would have with no export route, which is
 * valid. It only types the class; constructors and statics read the real path
 * through `js_util`. It is under the root, so it never names a bare global
 * that dart2js reserves for a native class.
 */
function typingPath(facet: SymbolFacet, context: EmitContext): string {
  const own = jsSegments(facet, { ...context, routes: undefined, segmentsOverride: undefined });
  return isExpressiblePath(own) ? own.join(".") : dartName(facet.ir);
}

function jsAnnotation(path: string, indent = ""): string {
  return `${indent}@JS(${dartString(path)})`;
}

function memberAnnotation(binding: IRBindingName, index: EmitContext["index"], indent = "  "): string[] {
  return isRenamed(binding, index) ? [jsAnnotation(jsName(binding), indent)] : [];
}

function computedComment(binding: IRBindingName, indent = "  "): string[] {
  return commentLines("//", `Unsupported computed JavaScript member preserved in IR: ${binding.name}`, indent);
}

/** The top-level name of something written beside the declaration being emitted (D-67). */
export function companion(context: EmitContext, plain: string): string {
  return context.index.companionName(context.currentFQN, plain);
}

function docs(node: { jsDoc?: string }, indent = ""): string[] {
  return dartDocLines(node.jsDoc, indent);
}

// ---------------------------------------------------------------------------
// Parameters

function parameterName(parameter: IRParameter): string {
  if (parameter.bindingPattern) {
    // `{p = null, d = false}` → `p_d` (js_facade_gen §12.1). The joined text is
    // a new identifier, so it is checked like any source name: `{switch: s}`
    // must not bind a parameter called `switch` (DAR-005).
    const names = [
      ...parameter.bindingPattern.text.matchAll(/(?:^|[{,[])\s*(?:\.\.\.)?([A-Za-z_$][\w$]*)/g),
    ].map((match) => match[1]);
    const joined = names.join("_").replace(/^_+/, "");
    if (joined && /^[A-Za-z$][\w$]*$/.test(joined)) return legalDartName(joined, "parameter");
  }
  return dartName(parameter);
}

/**
 * The Dart names a signature's parameters are written with, one list per
 * parameter: one name, or `REST_ARITY` for a polyfilled rest parameter.
 *
 * Names are allocated here, after expansion, because expansion makes new
 * ones: a destructured `{p, d}` becomes `p_d` and a rest `args` becomes
 * `args1`…`args5`, and either can meet a parameter the source wrote with that
 * name (DAR-005). A name already taken gains a trailing `_`; a rest parameter
 * takes the first base whose every expansion is free.
 */
export function signatureParameterNames(parameters: readonly IRParameter[]): string[][] {
  const used = new Set<string>();
  const result: string[][] = parameters.map(() => []);
  // Written names first, so a source name keeps its spelling when an expansion
  // would collide with it; then joined destructuring names, then rest copies.
  for (const expanded of [false, true]) {
    parameters.forEach((parameter, index) => {
      if (parameter.isRest || (parameter.bindingPattern !== undefined) !== expanded) return;
      let name = parameterName(parameter);
      while (used.has(name)) name = `${name}_`;
      used.add(name);
      result[index] = [name];
    });
  }
  parameters.forEach((parameter, index) => {
    if (!parameter.isRest) return;
    let base = parameterName(parameter);
    const expand = (stem: string) =>
      Array.from({ length: REST_ARITY }, (_, i) => `${stem}${i + 1}`);
    while (expand(base).some((name) => used.has(name))) base = `${base}_`;
    const names = expand(base);
    names.forEach((name) => used.add(name));
    result[index] = names;
  });
  return result;
}

/** Positional parameters, with rest parameters polyfilled (`E-31`). */
export function formatParameters(
  parameters: readonly IRParameter[],
  context: EmitContext,
  modifier = "",
): string {
  const required: string[] = [];
  const optional: string[] = [];
  const names = signatureParameterNames(parameters);
  parameters.forEach((parameter, position) => {
    if (parameter.isRest) {
      const element = restElement(parameter, context);
      for (const name of names[position]) optional.push(`${modifier}${element} ${name}`);
      return;
    }
    const text = `${modifier}${emitType(parameter.type, context)} ${names[position][0]}`;
    (parameter.isOptional || optional.length > 0 ? optional : required).push(text);
  });
  const parts: string[] = [];
  if (required.length > 0) parts.push(required.join(", "));
  if (optional.length > 0) parts.push(`[${optional.join(", ")}]`);
  return parts.join(", ");
}

function nullableType(type: IRType, context: EmitContext): string {
  const text = emitType(type, context);
  return typeAdmitsNull(type, context) ? text : `${text}?`;
}

// ---------------------------------------------------------------------------
// Members shared by classes and interfaces

interface MemberSink {
  body: string[];
  extension: string[];
  topLevel: string[];
  /** The owner's JavaScript object, once a member that needs it has been written (`ownerObject`). */
  ownerObject?: string;
  /** Setters written to partner an own getter (D-48 rule 9), by Dart name: the class provides them. */
  partners?: Set<string>;
}

interface MemberOptions {
  ownerDartName: string;
  ownerJsPath: string;
  /** The owner's real path, segment by segment: what `ownerObject` reads (HD-26, HD-27). */
  ownerSegments: readonly string[];
  /**
   * The owner's real path is not an `@JS` path (HD-27), so its `@JS` annotation
   * only types it and every static member is a `js_util` accessor.
   */
  staticsViaJsUtil?: boolean;
  context: EmitContext;
  /**
   * Instance members inherited from project supertypes, by JavaScript name,
   * with the context their types are emitted in (type arguments substituted).
   */
  inherited: ReadonlyMap<string, readonly InheritedMember[]>;
  /** The method whose type parameters a restated member takes, when it is not looked up in `inherited`. */
  genericsFrom?: InheritedMember;
  /** Class type parameters are not in scope for statics in Dart. */
  staticContext?: EmitContext;
  /** The writable members and the own getters of the set being emitted, by JavaScript name. */
  ownSetters?: ReadonlySet<string>;
  ownGetters?: ReadonlyMap<string, IRGetAccessor>;
}

function contextFor(member: { isStatic: boolean }, options: MemberOptions): MemberOptions {
  return member.isStatic && options.staticContext
    ? { ...options, context: options.staticContext }
    : options;
}

interface InheritedMember {
  member: IRProperties | IRMethod | IRGetAccessor | IRSetAccessor;
  kind: "property" | "method" | "getter" | "setter";
  context: EmitContext;
  /** From a structural-conformance edge (`E-43`): `covariant` only where the member differs from it. */
  viaShape?: boolean;
  /** Reached through a supertype PJS resolved from an alias or a wrapper (it was left out before). */
  viaExpansion?: boolean;
  /** The class or interface that declares it. */
  owner: IRClass | IRInterface;
  /** The same member seen through a raw clause (instantiated to bounds, not to TypeScript's defaults). */
  rawContext?: EmitContext;
}

function covariantPrefix(member: IRBindingName & { isStatic: boolean }, options: MemberOptions): string {
  // A member of the class's extension overrides nothing, and `covariant` is a syntax error there (D-48 rule 3).
  if (member.isStatic || isRenamed(member, options.context.index)) return "";
  const chain = options.inherited.get(jsName(member));
  if (!chain) return "";
  // A structural-conformance edge (`E-43`) adds `covariant` only where the member differs from the shape's:
  // identical members already override it.
  return chain.some((entry) => !entry.viaShape || shapeMemberDiffers(member, entry, options)) ? "covariant " : "";
}

/** Whether an own member's type is not the type its structural-conformance shape gives that member. */
function shapeMemberDiffers(
  member: IRBindingName & { isStatic: boolean },
  entry: InheritedMember,
  options: MemberOptions,
): boolean {
  const own = member as Partial<IRProperties & IRSetAccessor>;
  const ownText = own.parameter
    ? emitType(own.parameter.type, options.context)
    : own.type
      ? propertyType(own as IRProperties, options.context)
      : undefined;
  const shape = entry.member as Partial<IRProperties & IRSetAccessor>;
  const shapeText = shape.parameter
    ? emitType(shape.parameter.type, entry.context)
    : shape.type
      ? propertyType(shape as IRProperties, entry.context)
      : undefined;
  return ownText === undefined || shapeText === undefined || ownText !== shapeText;
}

/** The type an inherited member exposes (property/getter type, return type). */
function inheritedValueType(inherited: InheritedMember): IRType | undefined {
  const member = inherited.member as Partial<IRProperties & IRMethod & IRSetAccessor>;
  if (inherited.kind === "method") return member.returnType;
  if (inherited.kind === "setter") return member.parameter?.type;
  return member.type;
}

function isTopLike(text: string, context: EmitContext): boolean {
  return (
    text === "dynamic" ||
    text === "void" ||
    text === "Object?" ||
    context.plan.supportIsDynamicLike(text)
  );
}

/**
 * Whether `child` provably overrides `parent` in Dart. TypeScript checks
 * overrides structurally; Dart checks them nominally, so anything not
 * provable here is emitted with the parent's type instead.
 */
function provableSubtype(
  child: IRType,
  childContext: EmitContext,
  parent: IRType,
  parentContext: EmitContext,
): boolean {
  const c = emitType(child, childContext);
  const p = emitType(parent, parentContext);
  if (c === p || isTopLike(p, parentContext) || c === "Never") return true;
  const parentNullable = typeAdmitsNull(parent, parentContext);
  const childNullable = typeAdmitsNull(child, childContext);
  if (childNullable && !parentNullable) return false;
  const strip = (text: string) => (text.endsWith("?") ? text.slice(0, -1) : text);
  if (strip(c) === strip(p)) return true;
  if (strip(p) === "Object" || (strip(p) === "Function" && / Function[<(]/.test(c))) return true;
  if (c === "Null") return parentNullable;
  const childTarget = child.reference?.resolvedFQN;
  const parentTarget = parent.reference?.resolvedFQN;
  if (childTarget && parentTarget) {
    if (childTarget === parentTarget) {
      // The same class with other type arguments is a subtype only through them: Dart generics are covariant.
      const childArgs = child.genericArgs ?? [];
      const parentArgs = parent.genericArgs ?? [];
      if (childArgs.length === 0 || parentArgs.length === 0) return true;
      return parentArgs.every((argument, index) => {
        const own = childArgs[index];
        return own === undefined || provableSubtype(own, childContext, argument, parentContext);
      });
    }
    return reachesSupertype(childTarget, parentTarget, childContext);
  }
  return false;
}

/** What the type emitter asks about project types (D-48 rule 6), answered over the supertypes Dart keeps. */
export const NOMINAL: NominalTypes = {
  subtype: (from, to, context) => from === to || reachesSupertype(from, to, context),
  resolve: (type, context) => resolveNominal(type, context),
  argumentsWithin: (type, context, bound, boundContext) => {
    const [wanted] = expandHeritage(bound, boundContext);
    const target = heritageTarget(wanted, boundContext);
    if (!target || !wanted.genericArgs?.length) return true;
    const found = instantiationOf(type, context, target.fqn);
    if (!found) return true;
    // Compared as they are written, a widened argument as its bound. A clause without arguments is raw in Dart: each
    // is the bound its parameter keeps, or `dynamic`.
    const own = found.type.genericArgs?.length
      ? emittedArguments(target.typeParams, found.type.genericArgs, found.context)
      : target.typeParams.map((parameter) =>
          parameter.constraint && keptBoundText(parameter, found.context) !== undefined ? parameter.constraint : ANY,
        );
    return emittedArguments(target.typeParams, wanted.genericArgs, boundContext).every(
      (argument, index) =>
        isTopLike(emitType(argument, boundContext), boundContext) ||
        provableSubtype(own[index], found.context, argument, boundContext),
    );
  },
};

/** How a type instantiates the project type `fqn` it is or reaches through the supertypes Dart keeps. */
function instantiationOf(
  type: IRType,
  context: EmitContext,
  fqn: string,
  seen = new Set<string>(),
): { type: IRType; context: EmitContext } | undefined {
  for (const resolved of expandHeritage(type, context)) {
    const target = heritageTarget(resolved, context);
    if (!target || seen.has(target.fqn)) continue;
    if (target.fqn === fqn) return { type: resolved, context };
    seen.add(target.fqn);
    const ir = target.facet.ir;
    if (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface) continue;
    const inner = { ...withSubstitution(context, target.typeParams, resolved.genericArgs, context), notes: undefined };
    for (const parent of parentsOf(ir as IRClass | IRInterface, inner)) {
      const found = instantiationOf(parent, inner, fqn, seen);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * The project class or interface a type is in Dart. An alias of an intersection is a typedef of the intersection's
 * first member (its `intersection` lowering), so for subtyping that member is what it is.
 */
function resolveNominal(type: IRType, context: EmitContext, seen = new Set<string>()): string | undefined {
  for (const resolved of expandHeritage(type, context)) {
    const target = heritageTarget(resolved, context);
    const kind = target?.facet.ir.kind;
    if (target && (kind === IRDeclKind.Class || kind === IRDeclKind.Interface)) return target.fqn;
    if (target && kind === IRDeclKind.TypeAlias && !seen.has(target.fqn)) {
      const map = new Map<string, IRType>();
      target.typeParams.forEach((parameter, index) => {
        const arg = resolved.genericArgs?.[index] ?? parameter.default;
        if (arg) map.set(parameter.name, arg);
      });
      const body = substituteTypeParameters((target.facet.ir as IRTypeAlias).type, map);
      const first = body.kind === TypeKind.Intersection ? body.intersectionTypes?.[0] : undefined;
      const found = first ? resolveNominal(first, context, new Set([...seen, target.fqn])) : undefined;
      if (found) return found;
    }
  }
  return undefined;
}

function reachesSupertype(fromFQN: string, toFQN: string, context: EmitContext): boolean {
  const seen = new Set<string>();
  const queue = [fromFQN];
  while (queue.length > 0) {
    const fqn = queue.shift()!;
    if (fqn === toFQN) return true;
    if (seen.has(fqn)) continue;
    seen.add(fqn);
    const target = context.index.typeTarget(fqn);
    if (target?.kind !== "type") continue;
    const ir = target.facet.ir;
    if (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface) continue;
    factsOf(context.index).fqns.set(ir, fqn);
    for (const parent of parentsOf(ir as IRClass | IRInterface, context)) {
      if (parent.reference?.resolvedFQN) queue.push(parent.reference.resolvedFQN);
    }
  }
  return false;
}

/**
 * The context an overridden member's types are written in under the member that
 * overrides it. A method's own type parameters are not in the class-level
 * context it was inherited with: they stand for the overrider's, by position
 * (TypeScript matches them so when it compares the signatures, and Dart needs the
 * same count). A parameter the overrider has no counterpart for is left out of the
 * scope, so a class-level name it shadows cannot answer for it.
 */
function overriddenContext(
  inherited: InheritedMember,
  ownTypeParams: readonly IRTypeParam[] | undefined,
  ownContext: EmitContext,
): EmitContext {
  if (inherited.kind !== "method" || !ownTypeParams) return inherited.context;
  const parentParams = (inherited.member as IRMethod).typeParams;
  if (parentParams.length === 0) return inherited.context;
  const scope = new Map(inherited.context.scope);
  // They have the overrider's bounds as well, which are the overridden method's (`matchBounds`).
  const bounds = new Map(inherited.context.bounds);
  parentParams.forEach((parameter, index) => {
    const own = ownTypeParams[index];
    const text = own ? (ownContext.scope.get(own.name) ?? own.dartName ?? own.name) : undefined;
    if (text) scope.set(parameter.name, text);
    else scope.delete(parameter.name);
    if (own?.constraint) bounds.set(parameter.name, own);
    else bounds.delete(parameter.name);
  });
  return { ...inherited.context, scope, bounds };
}

/** Emitted value type for an overriding member, corrected when unprovable. */
/** The doc-comment lines for a correction `chooseValueType` or `overrideParameters` made (D-49 point 8). */
function correctionNote(note: string | readonly string[] | undefined, indent = "  "): string[] {
  if (note === undefined) return [];
  return (typeof note === "string" ? [note] : note).flatMap((line) => commentLines("///", line, indent));
}

/**
 * The type an overriding member is written with, and the IR type and context it stands for. When it is not the type
 * TypeScript declared, `note` says so, in the words of a doc comment: what was declared (`written`, for example
 * `width?: number`), what Dart has instead and which overridden member decided it (D-09, D-49 point 8).
 */
function chooseValueType(
  member: IRBindingName & { isStatic: boolean },
  type: IRType,
  text: string,
  options: MemberOptions,
  ownTypeParams?: readonly IRTypeParam[],
  ownKind: "method" | "accessor" = "accessor",
  role: "get" | "set" | "both" = "both",
  written?: string,
  legacyType?: IRType,
): { text: string; type: IRType; context: EmitContext; note?: string } {
  const own = { text, type, context: options.context };
  // Extension members override nothing (D-48 rule 3). The chain compares like with like: a method's return
  // type with its overridden methods', a property's type with its overridden properties' (D-48 rule 1, I-05).
  if (member.isStatic || isRenamed(member, options.context.index)) return own;
  // A getter is compared with the getters and properties it overrides, a setter with the setters and properties:
  // a setter's parameter type is not what a getter returns.
  const comparable = (kind: InheritedMember["kind"]) =>
    ownKind === "method"
      ? kind === "method"
      : kind !== "method" && (role === "both" || (role === "get" ? kind !== "setter" : kind !== "getter"));
  const entries = options.inherited.get(jsName(member)) ?? [];
  const ancestors = entries.filter((entry) => !entry.viaShape && comparable(entry.kind));
  if (ancestors.length === 0) return own;
  // The effective type is the first in [own, nearest, …, furthest] that is
  // provably a subtype of every type after it, so each ancestor's own
  // correction is respected.
  type Link = { type: IRType; context: EmitContext; optional: boolean; owner?: string };
  const link = (inherited: InheritedMember, context: EmitContext): Link | undefined => {
    const parentType = inheritedValueType(inherited);
    if (!parentType) return undefined;
    return {
      type: parentType,
      context: overriddenContext({ ...inherited, context }, ownTypeParams, options.context),
      optional: inherited.kind === "property" && (inherited.member as IRProperties).isOptional,
      owner: `${inherited.owner.name}.${inherited.member.name}`,
    };
  };
  const present = <T,>(value: T | undefined): value is T => value !== undefined;
  const choose = (links: readonly Link[], first: Link): { link: Link; index: number } => {
    const all = [first, ...links];
    for (let i = 0; i < all.length; i++) {
      if (all.slice(i + 1).every((later) => provableSubtype(all[i].type, all[i].context, later.type, later.context))) {
        return { link: all[i], index: i };
      }
    }
    return { link: first, index: 0 };
  };
  const render = (link: Link) => {
    const chosenText = emitType(link.type, link.context);
    const nullable = link.optional && !typeAdmitsNull(link.type, link.context);
    return {
      text: nullable ? `${chosenText}?` : chosenText,
      type: nullable ? { ...link.type, isNullable: true } : link.type,
      context: link.context,
    };
  };
  const ownLink: Link = { type, context: options.context, optional: false };
  const links = ancestors.flatMap((inherited) =>
    [link(inherited, inherited.context), ...(inherited.rawContext ? [link(inherited, inherited.rawContext)] : [])].filter(present),
  );
  const picked = choose(links, ownLink);
  if (picked.index === 0) return own;
  const result = render(picked.link);
  if (written === undefined || result.text === text) return result;
  // Was this correction there before PJS? What the earlier chain (every overridden member of the name, whatever its kind,
  // through TypeScript's own heritage, the declared types of an optional member) would have written is not news.
  const earlier = entries
    .filter((entry) => !entry.viaShape && !entry.viaExpansion)
    .map((entry) => link(entry, entry.context))
    .filter(present);
  const before = choose(earlier, { ...ownLink, type: legacyType ?? type });
  const unchanged = before.index !== 0 && render(before.link).text === result.text;
  if (unchanged) return result;
  // What changed: only whether the type admits null (an optional member over a required one), or the type.
  const baseOf = (value: string) => (value.endsWith("?") ? value.slice(0, -1) : value);
  const nullOnly = baseOf(result.text) === baseOf(text) && text.endsWith("?") && !result.text.endsWith("?");
  const instead = nullOnly ? "non-null" : codeSpan(plainText(result.text));
  return {
    ...result,
    note: `TypeScript: ${codeSpan(written)}; ${instead} here because the overridden member ${codeSpan(picked.link.owner ?? jsName(member))} is.`,
  };
}

/**
 * A setter that partners an own getter the supertypes have a setter for (D-48 rule 9, D-35's partner
 * setter): the getter's type must be a subtype of the setter's, so when Dart cannot prove it for the type
 * the supertype's setter takes, the class declares the setter itself, with the getter's type.
 */
function partnerSetter(
  member: IRBindingName & { isStatic: boolean },
  chosen: { text: string; type: IRType; context: EmitContext },
  sink: MemberSink,
  options: MemberOptions,
): void {
  if (member.isStatic || isRenamed(member, options.context.index) || options.ownSetters?.has(jsName(member))) return;
  const entry = (options.inherited.get(jsName(member)) ?? []).find(
    (candidate) =>
      !candidate.viaShape &&
      (candidate.kind === "setter" || (candidate.kind === "property" && !(candidate.member as IRProperties).isReadonly)),
  );
  if (!entry) return;
  const parameter = setterParameter(entry);
  if (provableSubtype(chosen.type, chosen.context, parameter.type, entry.context) || isDynamicLike(parameter.type, entry.context)) return;
  const name = memberName(member, options.context.index);
  sink.body.push(
    ...commentLines("//", `${jsName(member)}: a setter of the getter's type, which Dart needs below the setter it overrides`, "  "),
    ...memberAnnotation(member, options.context.index),
    `  external set ${name}(covariant ${chosen.text} value);`,
  );
  (sink.partners ??= new Set()).add(name);
}

/**
 * Dart overrides must accept every positional argument the overridden member
 * accepts and require no more. TypeScript subtypes may declare fewer
 * parameters; the parent's extra ones are appended as optional.
 */
function overrideParameters(
  method: IRMethod,
  context: EmitContext,
  options: MemberOptions,
): { text: string; notes: string[] } {
  const notes: string[] = [];
  const modifier = covariantPrefix(method, options);
  // Methods are compared with methods only, and a member of the class's extension overrides nothing (D-48 rules 1 and 3).
  const ancestors = method.isStatic || isRenamed(method, options.context.index)
    ? []
    : (options.inherited.get(jsName(method)) ?? []).filter((entry) => entry.kind === "method" && !entry.viaShape);
  if (ancestors.length === 0) {
    return { text: formatParameters(method.parameters, context, modifier), notes };
  }
  // An override requires no more than the fewest any overridden declaration requires: an ancestor's own
  // emission is already relaxed by its ancestors, so the minimum over the whole chain bounds it (D-48 rule 4).
  const requiredBy = (ancestor: InheritedMember) =>
    (ancestor.member as IRMethod).parameters.filter((p) => !p.isOptional && !p.isRest).length;
  const parentRequired = Math.min(...ancestors.map(requiredBy));
  const fewest = ancestors.find((ancestor) => requiredBy(ancestor) === parentRequired)!;
  const ownerOf = (ancestor: InheritedMember) => `${ancestor.owner.name}.${ancestor.member.name}`;
  // What the chain wrote before PJS: the nearest overridden member decides how many parameters stay required, and
  // only the members TypeScript's own heritage reaches, in their default view, decide a parameter's type. A change
  // from that is a correction this round names; what was already so is not news.
  const earlier = (options.inherited.get(jsName(method)) ?? []).filter((entry) => !entry.viaShape && !entry.viaExpansion);
  const earlierRequired = earlier[0]?.kind === "method" ? requiredBy(earlier[0]) : Infinity;
  // What the ancestors are emitted with, not what they declare: their own emission was padded (DAR-006).
  const slots = effectiveSlots(ancestors);
  const entries: { parameter: IRParameter; context: EmitContext }[] = [];
  method.parameters.forEach((parameter, index) => {
    let entry = { parameter, context };
    if (!parameter.isRest) {
      // A narrowed parameter is fine with `covariant`, a widened one always;
      // anything else is unrelated in Dart. The effective type is the first in
      // [own, nearest, …] related to every overridden declaration after it.
      const candidates: { type: IRType; context: EmitContext; owner?: string }[] = [
        { type: parameter.type, context },
        ...ancestors.flatMap((ancestor) => {
          const other = (ancestor.member as IRMethod).parameters[index];
          if (!other || other.isRest) return [];
          const views = [ancestor, ...(ancestor.rawContext ? [{ ...ancestor, context: ancestor.rawContext }] : [])];
          return views.map((view) => ({
            type: other.type,
            context: overriddenContext(view, method.typeParams, context),
            owner: ownerOf(ancestor),
          }));
        }),
      ];
      const related = (a: (typeof candidates)[number], b: (typeof candidates)[number]) =>
        provableSubtype(a.type, a.context, b.type, b.context) ||
        provableSubtype(b.type, b.context, a.type, a.context);
      const pick = (list: typeof candidates) =>
        list.find((candidate, i) => list.slice(i + 1).every((later) => related(candidate, later))) ?? list[list.length - 1];
      const chosen = pick(candidates);
      if (chosen !== candidates[0]) {
        entry = { parameter: { ...parameter, type: chosen.type }, context: chosen.context };
        const chosenText = emitType(chosen.type, chosen.context);
        const legacy = pick([
          candidates[0],
          ...earlier.flatMap((ancestor) => {
            const other = ancestor.kind === "method" ? (ancestor.member as IRMethod).parameters[index] : undefined;
            return other && !other.isRest
              ? [{ type: other.type, context: overriddenContext(ancestor, method.typeParams, context) }]
              : [];
          }),
        ]);
        const legacyText = legacy === candidates[0] ? undefined : emitType(legacy.type, legacy.context);
        if (chosenText !== emitType(parameter.type, context) && chosenText !== legacyText) {
          notes.push(
            `TypeScript parameter ${codeSpan(`${parameter.name}: ${parameter.type.originalText ?? parameter.type.name}`)}; ` +
              `${codeSpan(plainText(chosenText))} here because the overridden member ${codeSpan(chosen.owner ?? jsName(method))} is.`,
          );
        }
      }
    }
    if (index >= parentRequired && !parameter.isOptional && !parameter.isRest) {
      entry = { ...entry, parameter: { ...entry.parameter, isOptional: true } };
      if (index < earlierRequired) {
        notes.push(
          `TypeScript parameter ${codeSpan(parameter.name)} is required; optional here because the overridden member ${codeSpan(ownerOf(fewest))} requires fewer parameters.`,
        );
      }
    }
    entries.push(entry);
  });
  const ownHasRest = method.parameters.some((parameter) => parameter.isRest);
  if (!ownHasRest) {
    // Every position an ancestor accepts, a rest parameter counting as its REST_ARITY (D-48 rule 4).
    const own = method.parameters.length;
    for (let position = own; position < slots.length; position++) {
      const slot = slots[position];
      const text = { ...slot.parameter, isOptional: !slot.parameter.isRest };
      entries.push({ parameter: text, context: overriddenContext(slot.from, method.typeParams, context) });
      // One rest entry stands for all the positions a rest parameter covers.
      if (slot.parameter.isRest) break;
    }
  }
  return { text: formatMixedParameters(entries, modifier), notes };
}

/**
 * The positions the overridden declarations are emitted with, nearest declaration first: each one's own
 * parameters, then the positions the ones above it add. A rest parameter occupies REST_ARITY positions
 * and, as the last parameter, takes every position after it; positions the nearer declaration has
 * are not replaced by it, so the list is as long as the longest.
 */
function effectiveSlots(
  ancestors: readonly InheritedMember[],
): { parameter: IRParameter; from: InheritedMember }[] {
  let slots: { parameter: IRParameter; from: InheritedMember }[] = [];
  for (const ancestor of [...ancestors].reverse()) {
    const own: { parameter: IRParameter; from: InheritedMember }[] = [];
    for (const parameter of (ancestor.member as IRMethod).parameters) {
      const entry = { parameter, from: ancestor };
      if (parameter.isRest) {
        for (let i = 0; i < REST_ARITY; i++) own.push(entry);
      } else {
        own.push(entry);
      }
    }
    slots = [...own, ...slots.slice(own.length)];
  }
  return slots;
}

/** `formatParameters` for parameters drawn from different type contexts. */
function formatMixedParameters(
  entries: readonly { parameter: IRParameter; context: EmitContext }[],
  modifier: string,
): string {
  const required: string[] = [];
  const optional: string[] = [];
  const names = signatureParameterNames(entries.map((entry) => entry.parameter));
  entries.forEach(({ parameter, context }, position) => {
    if (parameter.isRest) {
      const element = restElement(parameter, context);
      for (const name of names[position]) optional.push(`${modifier}${element} ${name}`);
      return;
    }
    const text = `${modifier}${emitType(parameter.type, context)} ${names[position][0]}`;
    (parameter.isOptional || optional.length > 0 ? optional : required).push(text);
  });
  const parts: string[] = [];
  if (required.length > 0) parts.push(required.join(", "));
  if (optional.length > 0) parts.push(`[${optional.join(", ")}]`);
  return parts.join(", ");
}

function propertyType(property: IRProperties, context: EmitContext): string {
  return property.isOptional
    ? nullableType(property.type, context)
    : emitType(property.type, context);
}

/**
 * A member bound through `js_util` (HD-26): where its lines go, the Dart name
 * it takes, and the site it reads from. An instance member is a member of the
 * class's generated extension and reads `this`; a static or enum member is a
 * top-level accessor of the owner's library, `Owner_name`, and reads the
 * owner's JavaScript object.
 */
function jsUtilBinding(
  member: IRBindingName & { isStatic: boolean },
  sink: MemberSink,
  options: MemberOptions,
): { site: JsUtilSite; name: string; target: string[] } {
  const { context } = options;
  if (!member.isStatic) {
    // The extension's body sees the on-type's members unqualified: a member of the class
    // named like a `js_util` function must not capture the call (as in an augmentation).
    for (const fn of JS_UTIL_FUNCTIONS) if (context.shadowed?.has(fn)) context.plan.declare(fn);
    return { site: jsUtilSite(context, context, "  ", "this"), name: memberName(member, context.index), target: sink.extension };
  }
  const name = companion(options.context, `${options.ownerDartName}_${dartName(member)}`);
  context.plan.declarePublic(name);
  return { site: jsUtilSite(context, context, "", ownerObject(sink, options)), name, target: sink.topLevel };
}

function emitProperty(
  property: IRProperties,
  sink: MemberSink,
  options: MemberOptions,
): void {
  if (isComputed(property)) {
    sink.body.push(...computedComment(property));
    return;
  }
  if (needsJsUtil(property, options)) {
    const { site, name, target } = jsUtilBinding(property, sink, options);
    const type = propertyType(property, options.context);
    target.push(...jsUtilGetter(site, name, property, property.type, type, property));
    if (!property.isReadonly) target.push(jsUtilSetter(site, name, property, type, "value"));
    return;
  }
  // An optional member is nullable in Dart, so it overrides a required one only with the required one's type.
  const chosen = chooseValueType(
    property,
    property.isOptional ? { ...property.type, isNullable: true } : property.type,
    propertyType(property, options.context),
    options,
    undefined,
    "accessor",
    property.isReadonly ? "get" : "both",
    `${property.name}${property.isOptional ? "?" : ""}: ${property.type.originalText ?? property.type.name}`,
    property.type,
  );
  const type = chosen.text;
  const name = memberName(property, options.context.index);
  if (isTopLevelStatic(property, options)) {
    const binding = companion(options.context, `${options.ownerDartName}_${name}`);
    const path = `${options.ownerJsPath}.${jsName(property)}`;
    sink.topLevel.push(...docs(property), jsAnnotation(path), `external ${type} get ${binding};`);
    if (!property.isReadonly) {
      sink.topLevel.push(jsAnnotation(path), `external set ${binding}(${type} value);`);
    }
    return;
  }
  const target = isRenamed(property, options.context.index) ? sink.extension : sink.body;
  const statics = property.isStatic ? "static " : "";
  target.push(...docs(property, "  "), ...correctionNote(chosen.note));
  target.push(...memberAnnotation(property, options.context.index), `  external ${statics}${type} get ${name};`);
  if (!property.isReadonly) {
    target.push(
      ...memberAnnotation(property, options.context.index),
      `  external ${statics}set ${name}(${covariantPrefix(property, options)}${type} value);`,
    );
  } else {
    partnerSetter(property, chosen, sink, options);
  }
}

/**
 * The overridden method whose type parameters, in number and in bounds, every override below it has in Dart: the one
 * at the top of the chain that overrides nothing itself. Each method between it and the override was made to match
 * it, so what those declare says nothing about what they are in the output (RC2-010). Only a method in the class
 * body is overridden: an overload `f_1` or a renamed member is an extension's. Supertypes that disagree are not kept
 * together (`genericsClash`), so any such method answers for all. Undefined when no type parameter is involved.
 */
function genericsRoot(
  name: string,
  chain: readonly InheritedMember[],
  context: EmitContext,
): InheritedMember | undefined {
  const { index } = context;
  const methods = chain.filter((entry) => entry.kind === "method" && inClassBody(entry.member, index));
  const inheritsMethod = (owner: IRClass | IRInterface, seen = new Set<IRClass | IRInterface>()): boolean => {
    if (seen.has(owner)) return false;
    seen.add(owner);
    return parentsOf(owner, context).some((parent) => {
      const ir = heritageTarget(parent, context)?.facet.ir;
      if (!ir || (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface)) return false;
      const above = ir as IRClass | IRInterface;
      return above.methods.some((method) => jsName(method) === name && inClassBody(method, index)) || inheritsMethod(above, seen);
    });
  };
  return methods.find((entry) => !inheritsMethod(entry.owner));
}

function overriddenGenerics(method: IRMethod, options: MemberOptions): InheritedMember | undefined {
  // A static is emitted top-level and a renamed member into the class's
  // extension: neither overrides, so nothing needs matching (D-48 rule 3).
  if (method.isStatic || isRenamed(method, options.context.index)) return undefined;
  if (options.genericsFrom) return options.genericsFrom;
  const chain = options.inherited.get(jsName(method)) ?? [];
  if (method.typeParams.length === 0 && chain.every((entry) => !(entry.member as Partial<IRMethod>).typeParams?.length)) return undefined;
  return genericsRoot(jsName(method), chain, options.context);
}

/**
 * The bounds a method's type parameters keep in the output, by position, each in the environment of the class that
 * declares the method, with `names` for its type parameters. A raw clause is seen as Dart instantiates it.
 */
function emittedBounds(
  from: InheritedMember,
  names: readonly IRTypeParam[],
  context: EmitContext,
): (AdoptedTypeParam["adopted"] | undefined)[] {
  const seen = overriddenContext({ ...from, context: from.rawContext ?? from.context }, names, context);
  const environment = { ...seen, currentFQN: factsOf(context.index).fqns.get(from.owner) };
  return (from.member as IRMethod).typeParams.map((parameter) =>
    parameter.constraint && keptBoundText(parameter, environment) !== undefined
      ? { type: parameter.constraint, context: environment }
      : undefined,
  );
}

/** Whether two bounds are one type in Dart: the same text, once a typedef is the class it names. */
function sameBound(a: AdoptedTypeParam["adopted"] | undefined, b: AdoptedTypeParam["adopted"] | undefined): boolean {
  if (!a || !b) return !a && !b;
  // A scratch plan: comparing registers no import in the library being written.
  const plan = new LibraryPlan("");
  const text = (bound: AdoptedTypeParam["adopted"]) => {
    const context = { ...bound.context, plan, notes: undefined };
    return expandHeritage(bound.type, context).map((type) => emitType(type, context)).join("&");
  };
  return text(a) === text(b);
}

/**
 * A Dart override must declare as many type parameters as the method it
 * overrides, and TypeScript does not require that (`id(x: string): string`
 * over `id<T>(x: T): T`). The override then takes the overridden
 * method's type parameters (`genericsRoot`), renamed apart from its own: its own types relate
 * to them through `chooseValueType` and `overrideParameters`, which widen
 * to the overridden types where no subtype is provable, and a type parameter
 * of its own that Dart cannot declare reads as its bound (PLN-005).
 */
function genericOverride(method: IRMethod, options: MemberOptions): IRMethod {
  const overridden = overriddenGenerics(method, options);
  if (!overridden) return method;
  const parent = (overridden.member as IRMethod).typeParams;
  if (parent.length === method.typeParams.length) return method;
  // Own type parameters beyond the parent's count are replaced by their bound
  // (or `Object?`) everywhere in the signature.
  const kept = method.typeParams.slice(0, parent.length);
  const dropped = new Map<string, IRType>();
  for (const parameter of method.typeParams.slice(parent.length)) {
    dropped.set(parameter.name, parameter.constraint ?? OBJECT_NULLABLE);
  }
  const replace = (type: IRType): IRType => substituteTypeParameters(type, dropped);
  const own = new Set(kept.map((parameter) => parameter.name));
  const adopted: IRTypeParam[] = parent.map((parameter, index) => {
    const mine = kept[index];
    if (mine) return mine;
    let name = parameter.dartName ?? parameter.name;
    while (own.has(name) || options.context.scope.has(name)) name = `${name}$`;
    own.add(name);
    return { ...parameter, name, dartName: name };
  });
  return {
    ...method,
    typeParams: adopted,
    returnType: replace(method.returnType),
    parameters: method.parameters.map((parameter) => ({ ...parameter, type: replace(parameter.type) })),
  };
}

const ANY: IRType = { kind: TypeKind.Any, name: "any", isNullable: false };
const OBJECT_NULLABLE: IRType = { kind: TypeKind.Object, name: "Object", isNullable: true } as IRType;

/**
 * Dart matches an override's type-parameter bounds against the overridden
 * method's (dart2js: "Declared bound 'X' of type variable 'U' ... doesn't match
 * the bound 'Object?' on overridden method"), and TypeScript does not: it lets
 * an override narrow a bound, widen it or leave it out. The override therefore
 * has the bounds the overridden method has in the output (`genericsRoot`,
 * `emittedBounds`): where that method keeps none (its bound is a type
 * parameter, an enum, the owner's own class) the override's falls to a comment,
 * and where it keeps another one the override takes it (D-63). `declared` is
 * how many of the type parameters are the method's own: the rest are the
 * overridden method's (`genericOverride`).
 */
function matchBounds(
  method: IRMethod,
  declared: number,
  options: MemberOptions,
): { method: IRMethod; note?: string } | undefined {
  const overridden = overriddenGenerics(method, options);
  if (!overridden) return undefined;
  const ownContext = withTypeParams(options.context, method.typeParams);
  const wanted = emittedBounds(overridden, method.typeParams, ownContext);
  const dropped: string[] = [];
  const taken: string[] = [];
  const typeParams = method.typeParams.map((parameter, index): IRTypeParam => {
    const bound = wanted[index];
    const mine =
      parameter.constraint && keptBoundText(parameter, ownContext) !== undefined
        ? { type: parameter.constraint, context: ownContext }
        : undefined;
    if (index < declared && sameBound(mine, bound)) return parameter;
    const written = parameter.constraint
      ? `${parameter.name} extends ${parameter.constraint.originalText ?? plainText(emitType(parameter.constraint, ownContext))}`
      : undefined;
    if (!bound) {
      if (!mine) return parameter;
      if (index < declared) dropped.push(written!);
      return { ...parameter, constraint: undefined };
    }
    // No loss when TypeScript's own bound is the one taken (the override alone would have made it a comment).
    if (index < declared && !(parameter.constraint && sameBound({ type: parameter.constraint, context: ownContext }, bound))) {
      const text = plainText(emitType(bound.type, bound.context));
      taken.push(`${parameter.name} extends ${text} stands for ${written ?? `${parameter.name} without a bound`}`);
    }
    const adopted: AdoptedTypeParam = { ...parameter, constraint: bound.type, adopted: bound };
    return adopted;
  });
  if (typeParams.every((parameter, index) => parameter === method.typeParams[index])) return undefined;
  const notes = [
    ...(dropped.length > 0
      ? [`the overridden method's type parameter${dropped.length > 1 ? "s keep" : " keeps"} no Dart bound, so ${dropped.join(", ")} ${dropped.length > 1 ? "are" : "is"} left out: a Dart override's bound must match the overridden method's`]
      : []),
    ...(taken.length > 0 ? [`${taken.join(", ")}: a Dart override's bound must match the overridden method's`] : []),
  ];
  return { method: { ...method, typeParams }, ...(notes.length > 0 ? { note: notes.join("; ") } : {}) };
}

function emitMethod(method: IRMethod, sink: MemberSink, options: MemberOptions): void {
  if (isComputed(method)) {
    sink.body.push(...computedComment(method));
    return;
  }
  if (needsJsUtil(method, options)) {
    const { site, name, target } = jsUtilBinding(method, sink, options);
    target.push(...jsUtilMethod(site, name, method, jsName(method)));
    return;
  }
  const generic = genericOverride(method, options);
  if (generic !== method) {
    sink.body.push(
      ...commentLines(
        "//",
        `${jsName(method)}: declared with ${method.typeParams.length} type parameters over a method with ${generic.typeParams.length}; a Dart override takes the overridden method's`,
        "  ",
      ),
    );
  }
  const bounded = matchBounds(generic, method.typeParams.length, options);
  if (bounded?.note) {
    sink.body.push(...commentLines("//", `${jsName(method)}: ${bounded.note}`, "  "));
    options.context.notes?.push({ code: "BOUND_WIDENED", message: `${jsName(method)}: ${bounded.note}` });
  }
  method = bounded?.method ?? generic;
  const context = withTypeParams(options.context, method.typeParams);
  const chosenReturn = chooseValueType(
    method,
    method.returnType,
    emitType(method.returnType, context),
    { ...options, context },
    method.typeParams,
    "method",
    "both",
    `${method.name}(…): ${method.returnType.originalText ?? method.returnType.name}`,
  );
  const returnType = chosenReturn.text;
  const parameters = overrideParameters(method, context, options);
  const signature = `${returnType} %NAME%${emitTypeParams(method.typeParams, context)}(${parameters.text})`;
  const notes = [...(chosenReturn.note ? [chosenReturn.note] : []), ...parameters.notes];
  const name = memberName(method, options.context.index);
  if (isTopLevelStatic(method, options)) {
    const binding = companion(options.context, `${options.ownerDartName}_${name}`);
    sink.topLevel.push(
      ...docs(method),
      jsAnnotation(`${options.ownerJsPath}.${jsName(method)}`),
      `external ${signature.replace("%NAME%", binding)};`,
    );
    return;
  }
  const target = isRenamed(method, options.context.index) ? sink.extension : sink.body;
  const statics = method.isStatic ? "static " : "";
  target.push(
    ...docs(method, "  "),
    ...correctionNote(notes),
    ...memberAnnotation(method, options.context.index),
    `  external ${statics}${signature.replace("%NAME%", name)};`,
  );
}

function emitGetter(getter: IRGetAccessor, sink: MemberSink, options: MemberOptions): void {
  if (isComputed(getter)) {
    sink.body.push(...computedComment(getter));
    return;
  }
  if (needsJsUtil(getter, options)) {
    const { site, name, target } = jsUtilBinding(getter, sink, options);
    target.push(...jsUtilGetter(site, name, getter, getter.type, emitType(getter.type, options.context), getter));
    return;
  }
  const chosen = chooseValueType(
    getter,
    getter.type,
    emitType(getter.type, options.context),
    options,
    undefined,
    "accessor",
    "get",
    `get ${getter.name}(): ${getter.type.originalText ?? getter.type.name}`,
  );
  const type = chosen.text;
  const name = memberName(getter, options.context.index);
  if (isTopLevelStatic(getter, options)) {
    sink.topLevel.push(
      ...docs(getter),
      jsAnnotation(`${options.ownerJsPath}.${jsName(getter)}`),
      `external ${type} get ${companion(options.context, `${options.ownerDartName}_${name}`)};`,
    );
    return;
  }
  const target = isRenamed(getter, options.context.index) ? sink.extension : sink.body;
  target.push(
    ...docs(getter, "  "),
    ...correctionNote(chosen.note),
    ...memberAnnotation(getter, options.context.index),
    `  external ${getter.isStatic ? "static " : ""}${type} get ${name};`,
  );
  partnerSetter(getter, chosen, sink, options);
}

function emitSetter(setter: IRSetAccessor, sink: MemberSink, options: MemberOptions): void {
  if (isComputed(setter)) {
    sink.body.push(...computedComment(setter));
    return;
  }
  if (needsJsUtil(setter, options)) {
    const { site, name, target } = jsUtilBinding(setter, sink, options);
    const type = emitType(setter.parameter.type, options.context);
    target.push(jsUtilSetter(site, name, setter, type, parameterName(setter.parameter)));
    return;
  }
  const written = `set ${setter.name}(${setter.parameter.name}: ${setter.parameter.type.originalText ?? setter.parameter.type.name})`;
  const chosenParameter = chooseValueType(
    setter,
    setter.parameter.type,
    emitType(setter.parameter.type, options.context),
    options,
    undefined,
    "accessor",
    "set",
    written,
  );
  let parameterType = chosenParameter.text;
  let notes: string[] = chosenParameter.note ? [chosenParameter.note] : [];
  // The getter of the same declaration must be a subtype of its setter's type; when Dart cannot prove it,
  // the setter takes the getter's type (D-48 rule 9).
  const own = options.ownGetters?.get(jsName(setter));
  if (own && !setter.isStatic && !isRenamed(setter, options.context.index)) {
    const getter = chooseValueType(own, own.type, emitType(own.type, options.context), options);
    const taken = chooseValueType(setter, setter.parameter.type, parameterType, options, undefined, "accessor", "set");
    if (!provableSubtype(getter.type, getter.context, taken.type, taken.context) && !isDynamicLike(taken.type, taken.context)) {
      // The pair keeps its own types in TypeScript (5.1 lets a setter take what the getter is not a subtype of).
      notes = [`TypeScript: ${codeSpan(written)}; ${codeSpan(plainText(getter.text))} here because Dart needs the getter's type to be a subtype of its setter's.`];
      parameterType = getter.text;
    }
  }
  const parameter = `${covariantPrefix(setter, options)}${parameterType} ${parameterName(setter.parameter)}`;
  const name = memberName(setter, options.context.index);
  if (isTopLevelStatic(setter, options)) {
    sink.topLevel.push(
      jsAnnotation(`${options.ownerJsPath}.${jsName(setter)}`),
      `external set ${companion(options.context, `${options.ownerDartName}_${name}`)}(${parameter});`,
    );
    return;
  }
  const target = isRenamed(setter, options.context.index) ? sink.extension : sink.body;
  target.push(
    ...correctionNote(notes),
    ...memberAnnotation(setter, options.context.index),
    `  external ${setter.isStatic ? "static " : ""}set ${name}(${parameter});`,
  );
}

function indexKey(type: IRType): "String" | "num" | "Object" {
  if (type.kind === TypeKind.String) return "String";
  if (type.kind === TypeKind.Number) return "num";
  return "Object";
}

/** Index signatures with their real key/value types (`E-14`, `E-34`). */
function emitIndexSignatures(
  signatures: readonly IRIndexSignatures[],
  sink: MemberSink,
  context: EmitContext,
): void {
  if (signatures.length === 0) return;
  const keys = [...new Set(signatures.map((signature) => indexKey(signature.keyType)))];
  const values = [...new Set(signatures.map((signature) => emitType(signature.valueType, context)))];
  const key = keys.length === 1 ? keys[0] : "Object";
  const value = values.length === 1 ? values[0] : "dynamic";
  sink.extension.push(`  external ${value} operator [](${key} key);`);
  if (signatures.every((signature) => !signature.isReadonly)) {
    sink.extension.push(`  external void operator []=(${key} key, ${value} value);`);
  }
}

interface MemberSet {
  properties: readonly IRProperties[];
  methods: readonly IRMethod[];
  getAccessors: readonly IRGetAccessor[];
  setAccessors: readonly IRSetAccessor[];
}

function emitMembers(members: MemberSet, sink: MemberSink, given: MemberOptions): void {
  const options: MemberOptions = {
    ...given,
    ownSetters: new Set([
      ...members.setAccessors.filter((setter) => !setter.isStatic).map((setter) => jsName(setter)),
      ...members.properties.filter((property) => !property.isStatic && !property.isReadonly).map((property) => jsName(property)),
    ]),
    ownGetters: new Map(members.getAccessors.filter((getter) => !getter.isStatic).map((getter) => [jsName(getter), getter] as const)),
  };
  for (const property of members.properties) emitProperty(property, sink, contextFor(property, options));
  for (const method of members.methods) emitMethod(method, sink, contextFor(method, options));
  for (const getter of members.getAccessors) emitGetter(getter, sink, contextFor(getter, options));
  for (const setter of members.setAccessors) emitSetter(setter, sink, contextFor(setter, options));
}

/** A context mapping a declaration's type parameters to `dynamic`. */
function staticContextOf(
  typeParams: readonly { name: string }[],
  context: EmitContext,
): EmitContext | undefined {
  if (typeParams.length === 0) return undefined;
  const scope = new Map(context.scope);
  for (const parameter of typeParams) scope.set(parameter.name, "dynamic");
  return { ...context, scope };
}

// ---------------------------------------------------------------------------
// Heritage

interface Heritage {
  extendsClause?: string;
  implementsClauses: string[];
  dropped: string[];
  /** Project interfaces/classes whose members a concrete class must restate. */
  implemented: (IRInterface | IRClass)[];
  /** Supertypes left out because Dart forbids them (D-48 rules 1, 2 and 5). */
  leftOut: LeftOut[];
  renamedMembers: RenamedMember[];
}

function heritageTarget(type: IRType, context: EmitContext) {
  const fqn = type.reference?.resolvedFQN;
  const target = fqn ? context.index.typeTarget(fqn) : undefined;
  if (target?.kind !== "type") return undefined;
  const ir = target.facet.ir;
  if (ir.kind === IRDeclKind.Class || ir.kind === IRDeclKind.Interface) factsOf(context.index).fqns.set(ir, target.fqn);
  return target;
}

/** Whether a heritage type lowers to something Dart can `implement`. */
function implementable(type: IRType, context: EmitContext): boolean {
  const target = heritageTarget(type, context);
  if (target) {
    const ir = target.facet.ir;
    if (ir.kind === IRDeclKind.Class) return true;
    return (
      ir.kind === IRDeclKind.Interface &&
      !(isCallableOnly(ir as IRInterface, target.facet) && !typedefCycle(target.facet, context))
    );
  }
  const identity =
    type.host ??
    (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (identity) {
    switch (identity.qualifiedName) {
      case "Array":
      case "ReadonlyArray":
        return true;
      case "Partial":
      case "Required":
      case "Readonly":
        return !!type.genericArgs?.[0] && implementable(type.genericArgs[0], context);
    }
    return isPlatformType(identity);
  }
  return false;
}

/** Marks everything an implemented supertype (transitively) supplies. */
function provideDeep(
  declaration: IRClass | IRInterface,
  provide: (owner: IRClass | IRInterface) => void,
  context: EmitContext,
  seen = new Set<IRClass | IRInterface>(),
): void {
  if (seen.has(declaration)) return;
  seen.add(declaration);
  provide(declaration);
  for (const parent of parentsOf(declaration, context)) {
    const ir = heritageTarget(parent, context)?.facet.ir;
    if (ir && (ir.kind === IRDeclKind.Class || ir.kind === IRDeclKind.Interface)) {
      provideDeep(ir as IRClass | IRInterface, provide, context, seen);
    }
  }
}

function originalOf(type: IRType): string {
  return type.originalText ?? type.name;
}

const NATIVE_NAMES: ReadonlySet<string> = new Set(
  Object.values(BROWSER_TYPES).flatMap((names) => Object.keys(names)),
);

/**
 * dart2js rejects a non-static interop class bound to the same JavaScript
 * name as a class it implements natively (`AudioContext`, `WebGLProgram`).
 * That happens when a module library's exports are addressed as bare
 * globals; `--js-root` (for example `THREE`) qualifies them.
 */
function nativeConflict(path: string, name: string): EmitDiagnostic[] {
  return !path.includes(".") && NATIVE_NAMES.has(path)
    ? [{
        code: "NATIVE_NAME_CONFLICT",
        name,
        message: `${name} binds the bare global '${path}', which dart2js reserves for its native class; generate with --js-root <global> for module libraries`,
      }]
    : [];
}

interface ProvidedProperty {
  type: IRType;
  context: EmitContext;
  optional: boolean;
  readonly: boolean;
}

/** Instance properties and getters a declaration has, own first, then inherited. */
function providedProperties(
  declaration: IRClass | IRInterface,
  context: EmitContext,
  into = new Map<string, ProvidedProperty>(),
  seen = new Set<IRClass | IRInterface>(),
): Map<string, ProvidedProperty> {
  if (seen.has(declaration)) return into;
  seen.add(declaration);
  const setters = new Set(declaration.setAccessors.filter((s) => !s.isStatic).map((s) => jsName(s)));
  for (const property of declaration.properties) {
    if (property.isStatic || into.has(jsName(property))) continue;
    into.set(jsName(property), {
      type: property.type,
      context,
      optional: property.isOptional,
      readonly: property.isReadonly,
    });
  }
  for (const getter of declaration.getAccessors) {
    if (getter.isStatic || into.has(jsName(getter))) continue;
    into.set(jsName(getter), { type: getter.type, context, optional: false, readonly: !setters.has(jsName(getter)) });
  }
  for (const parent of declaredParents(declaration, context)) {
    const target = heritageTarget(parent, context);
    const ir = target?.facet.ir;
    if (!ir || (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface)) continue;
    const parentIR = ir as IRClass | IRInterface;
    providedProperties(
      parentIR,
      withSubstitution({ ...context, scope: new Map(context.scope) }, parentIR.typeParams, parent.genericArgs, context),
      into,
      seen,
    );
  }
  return into;
}

/**
 * Structural conformance (`E-43`): TypeScript accepts a `Vector3` wherever a
 * `Vector3Like` (`{ x; y; z }`) is expected; Dart needs the class to declare
 * it. Returns the shape interfaces this declaration provably satisfies and
 * does not already inherit: every shape property is present, no less
 * optional, writable when the shape's is, and of a provably compatible type,
 * and the shape has strictly fewer properties than the declaration provides.
 */
interface ShapeKeyMeta {
  optional: boolean;
  readonly: boolean;
}

const SHAPE_KEYS_CACHE = new WeakMap<object, Map<IRInterface, Map<string, ShapeKeyMeta>>>();

/**
 * Cached key/optionality/writability summary of a structural shape interface
 * (and its project parents) so non-matching `(class, shape)` pairs are rejected
 * in O(1) before walking heritage graphs or emitting types.
 */
function shapeKeys(declaration: IRInterface, index: EmitContext["index"]): Map<string, ShapeKeyMeta> {
  let byDecl = SHAPE_KEYS_CACHE.get(index);
  if (!byDecl) SHAPE_KEYS_CACHE.set(index, (byDecl = new Map()));
  const cached = byDecl.get(declaration);
  if (cached) return cached;
  const result = new Map<string, ShapeKeyMeta>();
  const collect = (decl: IRClass | IRInterface, seen: Set<IRClass | IRInterface>) => {
    if (seen.has(decl)) return;
    seen.add(decl);
    const setters = new Set<string>();
    for (const setter of decl.setAccessors) if (!setter.isStatic) setters.add(jsName(setter));
    for (const property of decl.properties) {
      if (property.isStatic) continue;
      const key = jsName(property);
      if (!result.has(key)) result.set(key, { optional: property.isOptional, readonly: property.isReadonly });
    }
    for (const getter of decl.getAccessors) {
      if (getter.isStatic) continue;
      const key = jsName(getter);
      if (!result.has(key)) result.set(key, { optional: false, readonly: !setters.has(key) });
    }
    const parents =
      decl.kind === IRDeclKind.Class
        ? [decl.extends, ...decl.implements].filter((type): type is IRType => !!type)
        : decl.extends;
    for (const parent of parents) {
      const fqn = parent.reference?.resolvedFQN;
      const target = fqn ? index.typeTarget(fqn) : undefined;
      if (target?.kind !== "type") continue;
      const ir = target.facet.ir;
      if (ir.kind === IRDeclKind.Class || ir.kind === IRDeclKind.Interface) {
        collect(ir as IRClass | IRInterface, seen);
      }
    }
  };
  collect(declaration, new Set());
  byDecl.set(declaration, result);
  return result;
}

function structuralConformances(
  declaration: IRClass | IRInterface,
  context: EmitContext,
): IRType[] {
  const self = context.currentFQN;
  if (!self) return [];
  const provided = providedProperties(declaration, context);
  if (provided.size < 2) return [];
  const result: IRType[] = [];
  for (const shape of context.index.shapes()) {
    if (shape.fqn === self) continue;
    const ir = shape.facet.ir as IRInterface;
    const keys = shapeKeys(ir, context.index);
    if (keys.size >= provided.size) continue;
    let keysFit = true;
    for (const [key, meta] of keys) {
      const own = provided.get(key);
      if (!own || (own.optional && !meta.optional) || (own.readonly && !meta.readonly)) {
        keysFit = false;
        break;
      }
    }
    if (!keysFit) continue;
    if (reachesDeclared(self, shape.fqn, context) || reachesDeclared(shape.fqn, self, context)) continue;
    // The shape's full property set, inherited included, on both sides.
    const required = [...providedProperties(ir, context)].map(([name, property]) => ({
      name,
      type: property.type,
      context: property.context,
      optional: property.optional,
      readonly: property.readonly,
    }));
    // Strict subset by name: conformance edges always go from more members to
    // fewer, so they can never form a cycle (equal shapes stay unrelated).
    if (required.length >= provided.size) continue;
    const fits = required.every((member) => {
      const own = provided.get(member.name);
      if (!own) return false;
      if (own.optional && !member.optional) return false;
      if (own.readonly && !member.readonly) return false;
      // A writable shape property would need a `covariant` setter for any
      // narrowing; require the identical type instead.
      if (!member.readonly) {
        return emitType(own.type, own.context) === emitType(member.type, member.context);
      }
      return provableSubtype(own.type, own.context, member.type, member.context);
    });
    if (!fits) continue;
    const name = ir.dartName ?? ir.name;
    result.push({
      kind: TypeKind.TypeReference,
      name,
      isNullable: false,
      originalText: name,
      reference: {
        writtenName: name,
        lookup: { kind: "checker", candidates: [shape.fqn] },
        resolvedFQN: shape.fqn,
        resolvedDartName: name,
      },
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// The supertypes a declaration keeps (D-48 rules 1, 2, 5 and 6)

type MemberKind = "method" | "accessor";

type LeftOutCode =
  | "HERITAGE_CYCLE"
  | "HERITAGE_DUPLICATE"
  | "HERITAGE_GENERIC_CONFLICT"
  | "HERITAGE_KIND_CONFLICT"
  | "HERITAGE_MEMBER_CONFLICT"
  | "HERITAGE_SHAPE_DROPPED";

/**
 * A member given a name of its own: it is the other kind than the member of its name in the `extends` class, which
 * cannot be left out, or (`hidden`) it is an extension's member and a supertype has a member of its name in the class.
 */
interface RenamedMember {
  name: string;
  renamed: string;
  hidden?: boolean;
}

/** A supertype TypeScript gave the declaration and Dart cannot take, with what made Dart refuse it. */
interface LeftOut {
  code: LeftOutCode;
  /** The supertype as TypeScript wrote it. */
  text: string;
  detail: string;
}

/**
 * The supertypes a declaration has in Dart: its TypeScript heritage after D-48's rules, then the
 * structural-conformance edges (`E-43`) that can compile. Decided once per declaration, from the
 * IR alone, and shared by everything that walks supertypes (the override chain, what a class must
 * restate, nominal subtyping), so no walker sees an edge another one left out.
 */
interface KeptHeritage {
  extendsType?: IRType;
  implementsTypes: IRType[];
  /** The kept supertypes that are structural-conformance edges. */
  shapes: ReadonlySet<IRType>;
  /** The kept supertypes that are not what TypeScript wrote: an alias or a `Partial`/`Required`/`Readonly` resolved. */
  expanded: ReadonlySet<IRType>;
  /** `extends X` / `implements X` for a supertype that lowers to no Dart class. */
  dropped: string[];
  leftOut: LeftOut[];
  renamedMembers: RenamedMember[];
}

function ownKinds(
  declaration: IRClass | IRInterface,
  into = new Map<string, Set<MemberKind>>(),
): Map<string, Set<MemberKind>> {
  const mark = (members: readonly (IRBindingName & { isStatic?: boolean })[], kind: MemberKind) => {
    for (const member of members) {
      if (member.isStatic) continue;
      const set = into.get(jsName(member)) ?? new Set<MemberKind>();
      set.add(kind);
      into.set(jsName(member), set);
    }
  };
  mark(declaration.methods, "method");
  mark(declaration.properties, "accessor");
  mark(declaration.getAccessors, "accessor");
  mark(declaration.setAccessors, "accessor");
  return into;
}

/**
 * Whether each name a class inherits from a supertype is a method or an accessor in Dart: the members in the class
 * bodies of the supertype and of its own supertypes, and those of the platform classes they implement. A member
 * renamed out of a class body hides nothing from the classes below it (RC2-012).
 */
function inheritedKindsOf(type: IRType, context: EmitContext, into: Map<string, Set<MemberKind>>, seen = new Set<object>()): void {
  const mark = (name: string, kind: MemberKind) => into.set(name, (into.get(name) ?? new Set<MemberKind>()).add(kind));
  for (const [name, set] of hostKinds(type, context) ?? []) for (const kind of set) mark(name, kind);
  const ir = heritageTarget(type, context)?.facet.ir;
  if (!ir || (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface) || seen.has(ir)) return;
  seen.add(ir);
  const owner = ir as IRClass | IRInterface;
  // Its supertypes first: deciding what it keeps decides which of its members are renamed.
  for (const parent of parentsOf(owner, context)) inheritedKindsOf(parent, context, into, seen);
  for (const method of owner.methods) if (inClassBody(method, context.index)) mark(jsName(method), "method");
  for (const member of [...owner.properties, ...owner.getAccessors, ...owner.setAccessors]) {
    if (inClassBody(member, context.index)) mark(jsName(member), "accessor");
  }
}

function kindConflict(
  kept: ReadonlyMap<string, ReadonlySet<MemberKind>>,
  candidate: ReadonlyMap<string, ReadonlySet<MemberKind>>,
): string | undefined {
  for (const [name, kinds] of candidate) {
    const have = kept.get(name);
    if (have && new Set([...have, ...kinds]).size > 1) return name;
  }
  return undefined;
}

/** Whether `from` reaches `to` through TypeScript's own heritage (the graph before any edge is left out). */
function reachesDeclared(from: string, to: string, context: EmitContext, seen = new Set<string>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  const target = context.index.typeTarget(from);
  if (target?.kind !== "type") return false;
  const ir = target.facet.ir;
  if (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface) return false;
  factsOf(context.index).fqns.set(ir, from);
  return declaredParents(ir as IRClass | IRInterface, context).some((parent) => {
    const fqn = heritageTarget(parent, context)?.fqn;
    return fqn !== undefined && reachesDeclared(fqn, to, context, seen);
  });
}

/**
 * Whether the class `from` is `to` or extends it, by the `extends` clauses alone (RC2-015). A cycle that goes through
 * an `implements` clause or an interface is broken there, and its `extends` clauses stay.
 */
function superclassReaches(from: string, to: string, context: EmitContext): boolean {
  const seen = new Set<string>();
  let current: string | undefined = from;
  while (current !== undefined && !seen.has(current)) {
    if (current === to) return true;
    seen.add(current);
    const target = context.index.typeTarget(current);
    const written = target?.kind === "type" && target.facet.ir.kind === IRDeclKind.Class ? (target.facet.ir as IRClass).extends : undefined;
    current = (written ? expandHeritage(written, context) : [])
      .map((type) => heritageTarget(type, context))
      .find((parent) => parent?.facet.ir.kind === IRDeclKind.Class)?.fqn;
  }
  return false;
}

/** Every generic project type a supertype is or reaches, with the Dart text of its type arguments. */
function genericAncestry(
  type: IRType,
  context: EmitContext,
  into: Map<string, string>,
  seen = new Set<string>(),
): void {
  const target = heritageTarget(type, context);
  if (!target || seen.has(target.fqn)) return;
  seen.add(target.fqn);
  const ir = target.facet.ir as IRClass | IRInterface;
  const inner = withSubstitution({ ...context, scope: new Map(context.scope) }, ir.typeParams, type.genericArgs, context);
  if (ir.typeParams.length > 0 && !into.has(target.fqn)) {
    // A raw clause stays raw (Dart instantiates it to bounds), so it is a set of arguments of its own.
    const args = type.genericArgs?.length
      ? ir.typeParams.map((parameter) => inner.scope.get(parameter.name) ?? "").join(", ")
      : "<raw>";
    into.set(target.fqn, args);
  }
  for (const grand of parentsOf(ir, inner)) genericAncestry(grand, inner, into, seen);
}

/** Dart's `List`, `Iterable` and `Object` members: an array-like type that declares one of these cannot implement `List`. */
const LIST_MEMBERS: ReadonlySet<string> = new Set(
  ("add addAll any asMap cast clear contains elementAt every expand fillRange first firstWhere fold followedBy forEach " +
    "getRange hashCode indexOf indexWhere insert insertAll isEmpty isNotEmpty iterator join last lastIndexOf " +
    "lastIndexWhere lastWhere length map noSuchMethod reduce remove removeAt removeLast removeRange removeWhere " +
    "replaceRange retainWhere reversed runtimeType setAll setRange shuffle single singleWhere skip skipWhile sort " +
    "sublist take takeWhile toList toSet toString where whereType").split(" "),
);

function clashesWithList(declaration: IRClass | IRInterface, context: EmitContext): boolean {
  for (const name of ownKinds(declaration).keys()) if (LIST_MEMBERS.has(name)) return true;
  for (const name of inheritedNames(declaration, context)) if (LIST_MEMBERS.has(name)) return true;
  return false;
}

function isArrayHeritage(type: IRType, context: EmitContext): boolean {
  const identity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  return identity !== undefined && (identity.qualifiedName === "Array" || identity.qualifiedName === "ReadonlyArray");
}

function heritageEnvironment(declaration: IRClass | IRInterface, fqn: string, context: EmitContext): EmitContext {
  const scope = new Map<string, string>();
  for (const parameter of declaration.typeParams) scope.set(parameter.name, parameter.dartName ?? parameter.name);
  // A scratch plan: deciding what a declaration keeps registers nothing in any library being written.
  return {
    ...context,
    plan: new LibraryPlan(""),
    scope,
    bounds: new Map(declaration.typeParams.flatMap((p) => (p.constraint ? [[p.name, p] as const] : []))),
    notes: undefined,
    shadowed: undefined,
    currentFQN: fqn,
    file: fqn.split("::")[0],
  };
}

function keptHeritage(declaration: IRClass | IRInterface, context: EmitContext): KeptHeritage {
  const { fqns, kept: byDeclaration, deciding } = factsOf(context.index);
  const cached = byDeclaration.get(declaration);
  if (cached) return cached;
  const fqn = fqns.get(declaration);
  if (!fqn || deciding.has(declaration)) {
    // Unknown or being decided: everything TypeScript wrote, undecided. Not cached.
    const types = declaredParents(declaration, context);
    const isClass = declaration.kind === IRDeclKind.Class;
    const extendsType = isClass ? types.find((t) => heritageTarget(t, context)?.facet.ir.kind === IRDeclKind.Class) : undefined;
    return {
      ...(extendsType ? { extendsType } : {}),
      implementsTypes: types.filter((t) => t !== extendsType),
      shapes: new Set(),
      expanded: new Set(),
      dropped: [],
      leftOut: [],
      renamedMembers: [],
    };
  }
  deciding.add(declaration);
  try {
    const kept = decideHeritage(declaration, fqn, context);
    byDeclaration.set(declaration, kept);
    return kept;
  } finally {
    deciding.delete(declaration);
  }
}

/** One declaration of an instance member a supertype brings, with the environment its types are written in. */
interface MemberSignature {
  method?: IRMethod;
  /** Where a declared method comes from, for its type parameters (`genericsClash`). */
  entry?: InheritedMember;
  /** The value type of a property or getter. */
  type?: IRType;
  context: EmitContext;
}

/**
 * Every instance member a supertype has, own and inherited, by JavaScript name. One that moved to an extension
 * (`renameMembers`) is none: the class body has the member of the class above it.
 */
function memberSignatures(type: IRType, env: EmitContext): Map<string, MemberSignature[]> {
  const signatures = new Map<string, MemberSignature[]>();
  const target = heritageTarget(type, env);
  const ir = target?.facet.ir;
  if (!ir || (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface)) return signatures;
  const declaration = ir as IRClass | IRInterface;
  const raw = !type.genericArgs?.length && declaration.typeParams.length > 0;
  const base = { ...env, scope: new Map(env.scope) };
  const context = raw
    ? withRawSubstitution(base, declaration.typeParams)
    : withSubstitution(base, declaration.typeParams, type.genericArgs, env);
  const add = (name: string, signature: MemberSignature) => {
    signatures.set(name, [...(signatures.get(name) ?? []), signature]);
  };
  const { renamed } = factsOf(env.index);
  // Deciding a type's heritage decides which of its members move.
  parentsOf(declaration, context);
  const own = (member: Member) => !member.isStatic && !isComputed(member) && !renamed.has(member);
  for (const method of declaration.methods) {
    if (own(method)) add(jsName(method), { method, context, entry: { member: method, kind: "method", context, owner: declaration } });
  }
  // A call signature next to members becomes a `call` method (§3.8): the first one is the one that is bound.
  const call = declaration.kind === IRDeclKind.Interface ? (declaration as IRInterface).callSignatures[0] : undefined;
  if (call && !signatures.has("call")) {
    const asMethod = { name: "call", isStatic: false, typeParams: call.typeParams, parameters: call.parameters, returnType: call.returnType };
    add("call", { method: asMethod as unknown as IRMethod, context });
  }
  for (const property of declaration.properties) {
    if (own(property)) add(jsName(property), { type: property.isOptional ? { ...property.type, isNullable: true } : property.type, context });
  }
  for (const getter of declaration.getAccessors) if (own(getter)) add(jsName(getter), { type: getter.type, context });
  for (const [name, entries] of inheritedMembers(declaration, context)) {
    for (const entry of entries) {
      if (entry.viaShape || entry.kind === "setter" || renamed.has(entry.member)) continue;
      const member = entry.member as IRMethod & IRProperties & IRGetAccessor;
      if (entry.kind === "method") add(name, { method: member, context: entry.context, entry });
      else add(name, { type: entry.kind === "property" && (member as IRProperties).isOptional ? { ...member.type, isNullable: true } : member.type, context: entry.context });
    }
  }
  return signatures;
}

/** The positions a method accepts, a rest parameter counting as REST_ARITY, and how many are required. */
function methodShape(method: IRMethod): { positions: IRParameter[]; required: number } {
  const positions: IRParameter[] = [];
  for (const parameter of method.parameters) {
    if (parameter.isRest) for (let i = 0; i < REST_ARITY; i++) positions.push(parameter);
    else positions.push(parameter);
  }
  return { positions, required: method.parameters.filter((p) => !p.isOptional && !p.isRest).length };
}

/** Whether signature `a` is provably a subtype of `b`: what a Dart override of `b` may be. */
function signatureWithin(a: MemberSignature, b: MemberSignature): boolean {
  if (a.method && b.method) {
    if (a.method === b.method) return true;
    if (a.method.typeParams.length !== b.method.typeParams.length) return false;
    const left = methodShape(a.method);
    const right = methodShape(b.method);
    if (left.positions.length < right.positions.length || left.required > right.required) return false;
    if (!provableSubtype(a.method.returnType, a.context, b.method.returnType, b.context)) return false;
    return right.positions.every((parameter, index) =>
      provableSubtype(parameter.type, b.context, left.positions[index].type, a.context),
    );
  }
  if (a.type && b.type) return provableSubtype(a.type, a.context, b.type, b.context);
  return false;
}

/** A member name two sets of supertypes declare with signatures neither one's is within (Dart needs one that is). */
function signatureConflict(
  kept: ReadonlyMap<string, readonly MemberSignature[]>,
  candidate: ReadonlyMap<string, readonly MemberSignature[]>,
  own: ReadonlySet<string>,
): string | undefined {
  for (const [name, mine] of candidate) {
    const theirs = kept.get(name);
    if (!theirs || own.has(name)) continue;
    for (const a of mine) {
      for (const b of theirs) {
        if (!signatureWithin(a, b) && !signatureWithin(b, a)) return name;
      }
    }
  }
  return undefined;
}

/**
 * A method two sets of supertypes have with type parameters that differ in number or in bounds: Dart wants an override
 * to match each, so no declaration of the type's own can satisfy both (RC2-010).
 */
function genericsClash(
  kept: ReadonlyMap<string, readonly MemberSignature[]>,
  candidate: ReadonlyMap<string, readonly MemberSignature[]>,
  context: EmitContext,
): string | undefined {
  const generic = (signatures: readonly MemberSignature[]) => signatures.some((signature) => signature.method?.typeParams.length);
  const rootOf = (name: string, signatures: readonly MemberSignature[]) =>
    genericsRoot(name, signatures.flatMap((signature) => (signature.entry ? [signature.entry] : [])), context);
  for (const [name, mine] of candidate) {
    const theirs = kept.get(name);
    if (!theirs || (!generic(mine) && !generic(theirs))) continue;
    const [a, b] = [rootOf(name, theirs), rootOf(name, mine)];
    if (!a || !b || a.member === b.member) continue;
    const names = (a.member as IRMethod).typeParams;
    if (names.length !== (b.member as IRMethod).typeParams.length) return name;
    const scoped = withTypeParams(context, names);
    const bounds = emittedBounds(b, names, scoped);
    if (emittedBounds(a, names, scoped).some((bound, index) => !sameBound(bound, bounds[index]))) return name;
  }
  return undefined;
}

/**
 * The instance members of the Dart SDK classes a heritage clause can name, by kind: a TypeScript supertype
 * whose members include one of these of the other kind cannot be implemented beside it. `dart:html`'s
 * `EventTarget` has a getter `on` where DOM-style emitters have a method.
 */
const HOST_MEMBER_KINDS: Readonly<Record<string, Readonly<Record<string, MemberKind>>>> = {
  EventTarget: { on: "accessor", addEventListener: "method", removeEventListener: "method", dispatchEvent: "method" },
};

function hostKinds(type: IRType, context: EmitContext): Map<string, Set<MemberKind>> | undefined {
  if (heritageTarget(type, context)) return undefined;
  const identity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  const table = identity ? HOST_MEMBER_KINDS[identity.qualifiedName] : undefined;
  return table ? new Map(Object.entries(table).map(([name, kind]) => [name, new Set<MemberKind>([kind])])) : undefined;
}

function decideHeritage(declaration: IRClass | IRInterface, fqn: string, requester: EmitContext): KeptHeritage {
  const env = heritageEnvironment(declaration, fqn, requester);
  const isClass = declaration.kind === IRDeclKind.Class;
  const kept: KeptHeritage = { implementsTypes: [], shapes: new Set(), expanded: new Set(), dropped: [], leftOut: [], renamedMembers: [] };
  const shapes = kept.shapes as Set<IRType>;
  const expanded = kept.expanded as Set<IRType>;
  const kinds = ownKinds(declaration);
  const inheritedKinds = new Map<string, Set<MemberKind>>();
  const instantiated = new Map<string, string>();
  const keptSignatures = new Map<string, MemberSignature[]>();
  const ownNames = new Set(ownKinds(declaration).keys());
  const ownName = dartName(declaration);
  let extendsFqn: string | undefined;
  const seenClauses = new Set<string>();

  const absorb = (type: IRType): void => {
    inheritedKindsOf(type, env, inheritedKinds);
    for (const [name, set] of inheritedKinds) {
      // A member of the other kind than the `extends` class has moves to the type's extension (`renameMembers`): what
      // its class body has is the superclass's.
      const own = kinds.get(name) ?? new Set<MemberKind>();
      const moves = type === kept.extendsType && ![...own].some((kind) => set.has(kind));
      if (moves) ownNames.delete(name);
      kinds.set(name, new Set([...(moves ? [] : own), ...set]));
    }
    const ancestry = new Map<string, string>();
    genericAncestry(type, env, ancestry);
    for (const [key, args] of ancestry) if (!instantiated.has(key)) instantiated.set(key, args);
    for (const [name, found] of memberSignatures(type, env)) {
      keptSignatures.set(name, [...(keptSignatures.get(name) ?? []), ...found]);
    }
  };

  const cycle = (): Omit<LeftOut, "text"> => ({
    code: "HERITAGE_CYCLE",
    detail: `it already has ${ownName} among its supertypes; Dart forbids a type implementing itself`,
  });

  const refusal = (type: IRType, target: ReturnType<typeof heritageTarget>): Omit<LeftOut, "text"> | undefined => {
    const reaches = target ? reachesDeclared(target.fqn, fqn, env) : false;
    const sameName = emitType(type, env).replace(/<.*$/s, "") === ownName;
    if (reaches || sameName) {
      return cycle();
    }
    if (target && extendsFqn === target.fqn) {
      return { code: "HERITAGE_DUPLICATE", detail: `it is the class ${ownName} extends; Dart forbids naming one class in both clauses` };
    }
    const ancestry = new Map<string, string>();
    genericAncestry(type, env, ancestry);
    for (const [key, args] of ancestry) {
      const had = instantiated.get(key);
      if (had !== undefined && had !== args) {
        return { code: "HERITAGE_GENERIC_CONFLICT", detail: "another supertype reaches the same generic type with other type arguments, which Dart forbids" };
      }
    }
    const host = hostKinds(type, env);
    const hostClash = host ? kindConflict(kinds, host) : undefined;
    if (hostClash !== undefined) {
      return { code: "HERITAGE_KIND_CONFLICT", detail: `member ${hostClash} is a method in one and a property or accessor in the other, which Dart forbids` };
    }
    const ir = target?.facet.ir;
    if (ir && (ir.kind === IRDeclKind.Class || ir.kind === IRDeclKind.Interface)) {
      const brought = new Map<string, Set<MemberKind>>();
      inheritedKindsOf(type, env, brought);
      const clash = kindConflict(kinds, brought);
      if (clash !== undefined) {
        return { code: "HERITAGE_KIND_CONFLICT", detail: `member ${clash} is a method in one and a property or accessor in the other, which Dart forbids` };
      }
      const signatures = memberSignatures(type, env);
      const generics = genericsClash(keptSignatures, signatures, env);
      if (generics !== undefined) {
        return { code: "HERITAGE_MEMBER_CONFLICT", detail: `method ${generics} has other type parameters or bounds in it than in another supertype, and a Dart override must match both` };
      }
      const unlike = signatureConflict(keptSignatures, signatures, ownNames);
      if (unlike !== undefined) {
        return { code: "HERITAGE_MEMBER_CONFLICT", detail: `member ${unlike} has signatures in it and in another supertype that Dart cannot unify without a redeclaration` };
      }
    }
    return undefined;
  };

  const admit = (type: IRType, via: "extends" | "implements" | "shape", written: IRType = type): void => {
    const target = heritageTarget(type, env);
    if (via === "extends" && isClass && target?.facet.ir.kind === IRDeclKind.Class && !kept.extendsType) {
      if (superclassReaches(target.fqn, fqn, env)) {
        kept.leftOut.push({ ...cycle(), text: `extends ${originalOf(written)}` });
        return;
      }
      kept.extendsType = type;
      if (type !== written) expanded.add(type);
      extendsFqn = target.fqn;
      absorb(type);
      return;
    }
    // A concrete class cannot implement `List` without its members; an abstract class or interface can (D-48 rule 2).
    const concreteArray =
      isArrayHeritage(type, env) &&
      ((isClass && !(declaration as IRClass).isAbstract) || clashesWithList(declaration, env));
    if (concreteArray || !(implementable(type, env) && (!isClass || target))) {
      kept.dropped.push(`${via === "extends" ? "extends" : "implements"} ${originalOf(written)}`);
      return;
    }
    const refused = refusal(type, target);
    if (refused) {
      kept.leftOut.push({ ...refused, text: `${via === "extends" ? "extends" : "implements"} ${originalOf(written)}` });
      return;
    }
    const key = emitType(type, env);
    if (seenClauses.has(key)) return;
    seenClauses.add(key);
    kept.implementsTypes.push(type);
    if (type !== written) expanded.add(type);
    if (via === "shape") shapes.add(type);
    absorb(type);
  };

  if (isClass) {
    const cls = declaration as IRClass;
    for (const type of cls.extends ? expandHeritage(cls.extends, env) : []) admit(type, "extends", cls.extends);
    for (const written of cls.implements) for (const type of expandHeritage(written, env)) admit(type, "implements", written);
  } else {
    for (const written of (declaration as IRInterface).extends ?? []) {
      for (const type of expandHeritage(written, env)) admit(type, "extends", written);
    }
  }
  for (const edge of structuralConformances(declaration, env)) {
    const shape = heritageTarget(edge, env);
    if (shape && !shapeEdgeCompiles(declaration, shape.facet.ir as IRInterface, env)) {
      kept.leftOut.push({
        code: "HERITAGE_SHAPE_DROPPED",
        text: `structurally ${originalOf(edge)}`,
        detail: "a writable member differs in optionality from the shape's, and the class that declares it cannot take a covariant setter; Dart would reject the override",
      });
      continue;
    }
    admit(edge, "shape");
  }
  renameMembers(declaration, inheritedKinds, requester.index, kept);
  return kept;
}

/**
 * The `extends` class cannot be left out: a member of this type that is the other kind than the class has under that
 * name is the type's own, in its extension, under a name of its own. What decides is what the class inherits in Dart,
 * so an overload already numbered `m_1` stays as it is, and the name given is one no member of the type or of its
 * supertypes has: Dart would find that member and never the extension's (RC2-012). For the same reason an overload
 * `m_1` below a member that is really called `m_1` takes another name.
 */
function renameMembers(
  declaration: IRClass | IRInterface,
  inherited: ReadonlyMap<string, ReadonlySet<MemberKind>>,
  index: EmitContext["index"],
  kept: KeptHeritage,
): void {
  const { renamed } = factsOf(index);
  const members: [Member, MemberKind][] = [
    ...declaration.methods.map((method): [Member, MemberKind] => [method, "method"]),
    ...[...declaration.properties, ...declaration.getAccessors, ...declaration.setAccessors].map((member): [Member, MemberKind] => [member, "accessor"]),
  ];
  const clashes = ([member, kind]: [Member, MemberKind]) => {
    const have = inClassBody(member, index) ? inherited.get(jsName(member)) : undefined;
    return have !== undefined && !have.has(kind);
  };
  const hidden = (member: Member) =>
    !member.isStatic && !isComputed(member) && !inClassBody(member, index) && inherited.has(dartName(member));
  const reserved = (member: Member) => !member.isStatic && dartName(member) === "dynamic";
  const moving = members.filter((entry) => clashes(entry) || hidden(entry[0]) || reserved(entry[0]));
  if (moving.length === 0) return;
  const taken = new Set(inherited.keys());
  for (const entry of members) if (!moving.includes(entry)) taken.add(memberName(entry[0], index));
  // A getter and its setter are one name.
  const names = new Map<string, string>();
  for (const [member] of moving) {
    const name = dartName(member);
    let free = names.get(name);
    if (free === undefined) {
      free = `JS$${name}`;
      for (let suffix = 2; taken.has(free); suffix++) free = `JS$${name}_${suffix}`;
      taken.add(free);
      names.set(name, free);
    }
    renamed.set(member, free);
    if (!reserved(member) && !kept.renamedMembers.some((entry) => entry.renamed === free)) kept.renamedMembers.push({ name, renamed: free, ...(inherited.has(jsName(member)) && jsName(member) === name ? {} : { hidden: true }) });
  }
}

/**
 * Whether a structural-conformance edge (`E-43`) can compile (D-48 rule 5). The class keeps the edge
 * and a `covariant` setter carries a writable member whose optionality differs from the shape's, but
 * only a setter that is declared in a class with `covariant` for it. An edge whose differing
 * member is declared by a superclass that does not carry it is kept only when no member differs.
 */
function shapeEdgeCompiles(declaration: IRClass | IRInterface, shape: IRInterface, context: EmitContext): boolean {
  const provided = providedProperties(declaration, context);
  const required = providedProperties(shape, context);
  for (const [name, member] of required) {
    if (member.readonly) continue;
    const own = provided.get(name);
    if (!own) continue;
    if (own.optional === member.optional && emitType(own.type, own.context) === emitType(member.type, member.context)) continue;
    // The concrete setter is the nearest declaration in the superclass chain.
    const owner = setterOwner(declaration, name, context);
    if (!owner) return false;
    if (owner === declaration) continue;
    // A superclass writes `covariant` on its setter when anything above it has a member of that name.
    if (!inheritedNames(owner, context).has(name)) return false;
  }
  return true;
}

/** The nearest class, from `declaration` up its `extends` chain, that declares a writable member `name`. */
function setterOwner(declaration: IRClass | IRInterface, name: string, context: EmitContext): IRClass | IRInterface | undefined {
  const seen = new Set<IRClass | IRInterface>();
  let owner: IRClass | IRInterface | undefined = declaration;
  while (owner && !seen.has(owner)) {
    seen.add(owner);
    const current: IRClass | IRInterface = owner;
    if (
      current.properties.some((p) => !p.isStatic && !p.isReadonly && jsName(p) === name) ||
      current.setAccessors.some((setter) => !setter.isStatic && jsName(setter) === name)
    ) {
      return current;
    }
    owner = superclassOf(current, context);
  }
  return undefined;
}

function superclassOf(declaration: IRClass | IRInterface, context: EmitContext): IRClass | undefined {
  if (declaration.kind !== IRDeclKind.Class) return undefined;
  const extendsType = keptHeritage(declaration, context).extendsType;
  const ir = extendsType ? heritageTarget(extendsType, context)?.facet.ir : undefined;
  return ir?.kind === IRDeclKind.Class ? (ir as IRClass) : undefined;
}

/** The instance names the kept supertypes of a declaration bring, transitively. */
function inheritedNames(declaration: IRClass | IRInterface, context: EmitContext): Set<string> {
  const names = new Set<string>();
  const seen = new Set<IRClass | IRInterface>([declaration]);
  const visit = (owner: IRClass | IRInterface) => {
    for (const parent of parentsOf(owner, context)) {
      const ir = heritageTarget(parent, context)?.facet.ir;
      if (!ir || (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface)) continue;
      const parentIR = ir as IRClass | IRInterface;
      if (seen.has(parentIR)) continue;
      seen.add(parentIR);
      for (const key of ownKinds(parentIR).keys()) names.add(key);
      visit(parentIR);
    }
  };
  visit(declaration);
  return names;
}

/** What a heritage type is rendered as: the clauses, the project types a class must restate, and what was left out. */
function renderHeritage(kept: KeptHeritage, context: EmitContext, isConcreteClass: boolean): Heritage {
  const heritage: Heritage = {
    implementsClauses: [],
    dropped: kept.dropped,
    implemented: [],
    leftOut: kept.leftOut,
    renamedMembers: kept.renamedMembers,
  };
  if (kept.extendsType) heritage.extendsClause = emitType(kept.extendsType, context);
  for (const type of kept.implementsTypes) {
    heritage.implementsClauses.push(emitType(type, context));
    const target = heritageTarget(type, context);
    if (target && isConcreteClass) heritage.implemented.push(target.facet.ir as IRInterface | IRClass);
  }
  heritage.implementsClauses = [...new Set(heritage.implementsClauses)];
  return heritage;
}

function heritageText(heritage: Heritage): string {
  let text = "";
  if (heritage.extendsClause) text += ` extends ${heritage.extendsClause}`;
  if (heritage.implementsClauses.length > 0) {
    text += ` implements ${heritage.implementsClauses.join(", ")}`;
  }
  return text;
}

function droppedHeritageComment(heritage: Heritage): string[] {
  const group = (code: LeftOutCode, sentence: string): string[] => {
    const texts = heritage.leftOut.filter((entry) => entry.code === code).map((entry) => entry.text);
    return texts.length > 0 ? commentLines("//", `${sentence}: ${texts.join(", ")}`) : [];
  };
  const renames = (hidden: boolean, reason: string): string[] => {
    const entries = heritage.renamedMembers.filter((entry) => (entry.hidden ?? false) === hidden);
    return entries.length > 0
      ? commentLines("//", `Members renamed, ${reason}: ${entries.map((entry) => `${entry.name} is ${entry.renamed}`).join(", ")}`)
      : [];
  };
  return [
    ...(heritage.dropped.length > 0
      ? commentLines("//", `Heritage with no Dart class to inherit from: ${heritage.dropped.join(", ")}`)
      : []),
    ...group("HERITAGE_KIND_CONFLICT", "Heritage left out, a member is a method in one and a property in the other"),
    ...group("HERITAGE_MEMBER_CONFLICT", "Heritage left out, a member it shares with another supertype has signatures Dart cannot unify"),
    ...group("HERITAGE_CYCLE", "Heritage left out, it already has this type among its supertypes"),
    ...group("HERITAGE_GENERIC_CONFLICT", "Heritage left out, another supertype reaches the same generic type with other type arguments"),
    ...group("HERITAGE_DUPLICATE", "Heritage left out, it is the class this type extends"),
    ...group("HERITAGE_SHAPE_DROPPED", "Structural conformance left out, a writable member differs in optionality and cannot take `covariant`"),
    ...renames(false, "the class this type extends has them as the other kind"),
    ...renames(true, "a supertype has other members of their names"),
  ];
}

/** The diagnostics for what a declaration's heritage lost: lowered to no Dart class, or forbidden by Dart. */
function heritageDiagnostics(name: string, heritage: Heritage): EmitDiagnostic[] {
  return [
    ...heritage.dropped.map((text) => ({
      code: "HERITAGE_DROPPED" as const,
      name,
      message: `${name}: ${text} has no Dart class to inherit from`,
    })),
    ...heritage.leftOut.map((entry) => ({
      code: entry.code,
      name,
      message: `${name}: ${entry.text} left out; ${entry.detail}`,
    })),
    ...heritage.renamedMembers.map((entry) => ({
      code: "MEMBER_KIND_CONFLICT" as const,
      name,
      message: entry.hidden
        ? `${name}: member ${entry.name} is emitted as ${entry.renamed}; a supertype of ${name} has another member named ${entry.name}, which would hide it`
        : `${name}: member ${entry.name} is emitted as ${entry.renamed}; the class ${name} extends has ${entry.name} as the other kind (a method against a property), which Dart forbids`,
    })),
  ];
}

/** Instance member keys a declaration (and its project supertypes) provides. */
function instanceMemberKeys(
  declaration: IRClass | IRInterface,
  context: EmitContext,
  seen = new Set<IRClass | IRInterface>(),
  keyOf: (member: IRBindingName) => string = jsName,
  includeStatic = false,
): Set<string> {
  const keys = new Set<string>();
  if (seen.has(declaration)) return keys;
  seen.add(declaration);
  const add = (members: readonly (IRBindingName & { isStatic?: boolean })[]) => {
    for (const member of members) {
      if (includeStatic || !member.isStatic) keys.add(keyOf(member));
    }
  };
  add(declaration.properties);
  add(declaration.methods);
  add(declaration.getAccessors);
  add(declaration.setAccessors);
  for (const parent of parentsOf(declaration, context)) {
    const target = heritageTarget(parent, context);
    if (!target) continue;
    const ir = target.facet.ir;
    if (ir.kind === IRDeclKind.Class || ir.kind === IRDeclKind.Interface) {
      for (const key of instanceMemberKeys(ir as IRClass | IRInterface, context, seen, keyOf, includeStatic)) {
        keys.add(key);
      }
    }
  }
  return keys;
}

/** The Dart names a class or interface declares for its members, statics included. */
export function declaredMemberNames(declaration: { kind: string }, index: EmitContext["index"]): ReadonlySet<string> {
  const names = new Set<string>();
  if (declaration.kind !== IRDeclKind.Class && declaration.kind !== IRDeclKind.Interface) return names;
  const owner = declaration as IRClass | IRInterface;
  for (const group of [owner.properties, owner.methods, owner.getAccessors, owner.setAccessors]) {
    for (const member of group) names.add(memberName(member, index));
  }
  return names;
}

/** The supertypes a declaration has in Dart (`keptHeritage`): the `extends` class, then what it implements. */
function parentsOf(declaration: IRClass | IRInterface, context: EmitContext): IRType[] {
  const kept = keptHeritage(declaration, context);
  return kept.extendsType ? [kept.extendsType, ...kept.implementsTypes] : kept.implementsTypes;
}

/** What TypeScript wrote, with aliases and `Partial`/`Required`/`Readonly` resolved, before any edge is left out. */
function declaredParents(declaration: IRClass | IRInterface, context: EmitContext): IRType[] {
  const written =
    declaration.kind === IRDeclKind.Class
      ? [declaration.extends, ...declaration.implements].filter((t): t is IRType => !!t)
      : declaration.extends ?? [];
  return written.flatMap((type) => expandHeritage(type, context));
}

/**
 * A supertype written as a type alias is the class or interface the alias names, and `Partial`, `Required`
 * and `Readonly` of a class or interface are that class or interface, as Dart writes them (D-48 rule 6).
 * An alias of an intersection keeps its handling: it is not a Dart class, so it is left out.
 */
function expandHeritage(type: IRType, context: EmitContext, seen = new Set<string>()): IRType[] {
  const identity =
    type.host ?? (type.reference?.resolvedFQN ? context.index.augmentedHost(type.reference.resolvedFQN) : undefined);
  if (identity && WRAPPERS.has(identity.qualifiedName) && type.genericArgs?.[0]) {
    return expandHeritage(type.genericArgs[0], context, seen);
  }
  const target = heritageTarget(type, context);
  if (!target || target.facet.ir.kind !== IRDeclKind.TypeAlias || seen.has(target.fqn)) return [type];
  const alias = target.facet.ir as IRTypeAlias;
  const map = new Map<string, IRType>();
  target.typeParams.forEach((parameter, index) => {
    const arg = type.genericArgs?.[index] ?? parameter.default;
    if (arg) map.set(parameter.name, arg);
  });
  const body = substituteTypeParameters(alias.type, map);
  if (body.kind !== TypeKind.TypeReference) return [type];
  const expanded = expandHeritage(body, context, new Set([...seen, target.fqn]));
  return expanded.length > 0 ? expanded : [type];
}

const WRAPPERS: ReadonlySet<string> = new Set(["Partial", "Required", "Readonly"]);

/**
 * Inherited JavaScript member names (for `covariant`) and every member Dart
 * name visible in the class body (for type-name shadowing).
 */
function inheritedMembers(
  declaration: IRClass | IRInterface,
  context: EmitContext,
): Map<string, InheritedMember[]> {
  const result = new Map<string, InheritedMember[]>();
  const seen = new Set<IRClass | IRInterface>([declaration]);
  const visit = (owner: IRClass | IRInterface, ownerContext: EmitContext, viaShape: boolean, viaExpansion = false) => {
    const { shapes, expanded } = keptHeritage(owner, ownerContext);
    for (const parent of parentsOf(owner, ownerContext)) {
      const target = heritageTarget(parent, ownerContext);
      const ir = target?.facet.ir;
      if (!ir || (ir.kind !== IRDeclKind.Class && ir.kind !== IRDeclKind.Interface)) continue;
      const parentIR = ir as IRClass | IRInterface;
      if (seen.has(parentIR)) continue;
      seen.add(parentIR);
      const throughShape = viaShape || shapes.has(parent);
      const throughExpansion = viaExpansion || expanded.has(parent);
      const raw = !parent.genericArgs?.length && parentIR.typeParams.length > 0;
      const substituted = withSubstitution(
        { ...ownerContext, scope: new Map(ownerContext.scope) },
        parentIR.typeParams,
        parent.genericArgs,
        ownerContext,
      );
      // The members are seen as the parent wrote them: its parameters keep the bounds it declared (a clause it
      // wrote is widened, or not, on those), and what this view finds is not a diagnostic of the type emitting.
      const bounds = new Map(substituted.bounds);
      for (const parameter of parentIR.typeParams) {
        if (parameter.constraint) bounds.set(parameter.name, parameter);
        else bounds.delete(parameter.name);
      }
      const parentContext: EmitContext = { ...substituted, bounds, notes: undefined };
      // A clause written without type arguments is raw in Dart: bounds, not the TypeScript defaults the view above
      // fills in (D-48 rule 6). Members are checked against both views, and written in the raw one only where the
      // other would not be valid, so output that compiles today keeps its text.
      const rawContext: EmitContext | undefined = raw
        ? {
            ...withRawSubstitution({ ...ownerContext, scope: new Map(ownerContext.scope) }, parentIR.typeParams),
            bounds,
            notes: undefined,
          }
        : undefined;
      const add = (
        members: readonly (IRProperties | IRMethod | IRGetAccessor | IRSetAccessor)[],
        kind: InheritedMember["kind"],
      ) => {
        for (const member of members) {
          if (member.isStatic) continue;
          const chain = result.get(jsName(member)) ?? [];
          chain.push({
            member,
            kind,
            context: parentContext,
            owner: parentIR,
            ...(rawContext ? { rawContext } : {}),
            ...(throughShape ? { viaShape: true } : {}),
            ...(throughExpansion ? { viaExpansion: true } : {}),
          });
          result.set(jsName(member), chain);
        }
      };
      add(parentIR.properties, "property");
      add(parentIR.methods, "method");
      add(parentIR.getAccessors, "getter");
      add(parentIR.setAccessors, "setter");
      visit(parentIR, parentContext, throughShape, throughExpansion);
    }
  };
  visit(declaration, context, false);
  return result;
}

function memberContext(
  declaration: IRClass | IRInterface,
  context: EmitContext,
): { context: EmitContext; inherited: Map<string, InheritedMember[]> } {
  const shadowed = instanceMemberKeys(declaration, context, new Set(), (member) => memberName(member, context.index), true);
  return {
    context: { ...context, shadowed },
    inherited: inheritedMembers(declaration, context),
  };
}

// ---------------------------------------------------------------------------
// Constructors

/** The class (or interface) whose construct signatures are being written. */
interface ConstructorOwner {
  name: string;
  /** Its FQN, to tell whether a signature's return type is the class itself. */
  fqn: string | undefined;
  typeParams: readonly IRTypeParam[];
}

/**
 * The context a construct signature is written in. A Dart constructor cannot be
 * generic, so the signature's own type parameters stand for the class's: each one
 * that is a whole type argument of the return type, when the return type is the
 * class itself, is the class's parameter at that position (the first, if it
 * appears at several), and the class's own bound governs
 * (`new <U>(x: U): Foo<U>` is `Foo(T x)`). One that is not fixed that way (absent
 * from the return type, only nested in an argument such as `Foo<U[]>`, or the
 * return type is not the class) is a named, documented typedef, and `degraded`
 * lists those the signature's parameters use (HD-25).
 */
function constructorEnvironment(
  signature: IRConstructSignature,
  owner: ConstructorOwner,
  context: EmitContext,
): { context: EmitContext; degraded: string[] } {
  if (signature.typeParams.length === 0) return { context, degraded: [] };
  const own = new Set(signature.typeParams.map((parameter) => parameter.name));
  const position = new Map<string, number>();
  const returned = signature.returnType;
  if (
    owner.fqn !== undefined &&
    returned?.kind === TypeKind.TypeReference &&
    returned.reference?.resolvedFQN === owner.fqn
  ) {
    (returned.genericArgs ?? []).forEach((argument, index) => {
      if (index >= owner.typeParams.length) return;
      const whole =
        argument.kind === TypeKind.TypeReference &&
        !argument.reference &&
        !argument.host &&
        !argument.isNullable &&
        (argument.genericArgs ?? []).length === 0 &&
        own.has(argument.name);
      if (whole && !position.has(argument.name)) position.set(argument.name, index);
    });
  }
  const used = new Set<string>();
  forEachIRTypeIn(signature.parameters, (type) => {
    if (type.kind === TypeKind.TypeReference && !type.reference && !type.host) used.add(type.name);
  });
  // Every text is read from the context as it is before any is rewritten: a swap
  // (`new <U, V>(…): Foo<V, U>`) reads both of the class's parameters.
  const texts = new Map<string, string>();
  const degraded: string[] = [];
  for (const parameter of signature.typeParams) {
    const at = position.get(parameter.name);
    if (at !== undefined) {
      const classParameter = owner.typeParams[at];
      texts.set(
        parameter.name,
        context.scope.get(classParameter.name) ?? classParameter.dartName ?? classParameter.name,
      );
      continue;
    }
    texts.set(parameter.name, constructorTypeParameter(context, owner.name, owner.fqn ?? owner.name, parameter.name));
    if (used.has(parameter.name)) degraded.push(parameter.name);
  }
  const scope = new Map(context.scope);
  for (const [name, text] of texts) scope.set(name, text);
  return { context: { ...context, scope }, degraded };
}

/**
 * A class whose real path `package:js` cannot express (HD-27) cannot have
 * `external` constructors, which would build `new <its @JS path>(…)`. Its
 * constructors are factories that construct the class from its object with
 * `js_util`.
 */
interface ConstructThrough {
  sink: MemberSink;
  owner: { ownerDartName: string; ownerSegments: readonly string[]; context: EmitContext };
  /** The Dart type a factory returns (`Box<T>`). */
  type: string;
}

function jsUtilConstructor(
  ctorName: string,
  parameters: readonly IRParameter[],
  scope: EmitContext,
  through: ConstructThrough,
): string[] {
  const { text, names, required } = jsUtilParameters(parameters, scope);
  // A member of the class named `callConstructor` would capture the call, as for an extension (`jsUtilBinding`).
  if (through.owner.context.shadowed?.has("callConstructor")) through.owner.context.plan.declare("callConstructor");
  const callConstructor = scope.plan.importName("package:js/js_util.dart", "callConstructor");
  const object = ownerObject(through.sink, through.owner);
  const call = (list: string) => `${callConstructor}<${through.type}>(${object}, ${list})`;
  const head = `  factory ${ctorName}(${text})`;
  if (required === names.length) return [`${head} => ${call(`[${names.join(", ")}]`)};`];
  const args = freshName("args", new Set(names));
  return [
    `${head} {`,
    `    final ${args} = <Object?>[${names.join(", ")}];`,
    `    while (${args}.length > ${required} && ${args}.last == null) {`,
    `      ${args}.removeLast();`,
    `    }`,
    `    return ${call(args)};`,
    `  }`,
  ];
}

function constructorLines(
  name: string,
  owner: ConstructorOwner,
  signatures: readonly IRConstructSignature[],
  context: EmitContext,
  generative: boolean,
  through?: ConstructThrough,
): { lines: string[]; diagnostics: EmitDiagnostic[] } {
  const lines: string[] = [];
  const diagnostics: EmitDiagnostic[] = [];
  signatures.forEach((signature, index) => {
    const ctorName = index === 0 ? name : `${name}.overload${index + 1}`;
    const keyword = index === 0 && generative ? "" : "factory ";
    const environment = constructorEnvironment(signature, owner, context);
    if (environment.degraded.length > 0) {
      const parameters = environment.degraded.join(", ");
      const inherited = owner.name === name ? "" : ` (inherited from ${owner.name})`;
      diagnostics.push({
        code: "CONSTRUCTOR_TYPE_PARAMETER_DEGRADED",
        name,
        message: `${name}: type parameter${environment.degraded.length > 1 ? "s" : ""} ${parameters} of a construct signature${inherited} cannot be mapped to a type parameter of ${owner.name} (it must be a whole type argument of the return type ${owner.name}<…>); Dart constructors cannot be generic, so it is a documented typedef for dynamic`,
      });
    }
    lines.push(
      ...docs(signature, "  "),
      ...(through
        ? jsUtilConstructor(ctorName, signature.parameters, environment.context, through)
        : [`  external ${keyword}${ctorName}(${formatParameters(signature.parameters, environment.context)});`]),
    );
  });
  return { lines, diagnostics };
}

/**
 * What a Dart caller may construct a class with, and whether TypeScript
 * forbids construction altogether.
 */
interface ConstructorPlan {
  /** Public constructor signatures: the class's own, or inherited when it declares none. */
  callable: IRConstructSignature[];
  /** The class that declares them: the class itself, or the superclass they are inherited from. */
  owner: ConstructorOwner;
  /**
   * The context the signatures are written in. An inherited constructor is the
   * superclass's, so its type parameters stand for the arguments the heritage
   * clauses gave them (`Child extends Base<string>` inherits `Child(String value)`),
   * through every level.
   */
  context: EmitContext;
  /**
   * The class has TypeScript constructors (its own, or the ones it inherits)
   * and none is public: `new C()` is a TypeScript error, so Dart must not get
   * a constructor either (the implicit one would build a Dart object that
   * bypasses the JavaScript constructor).
   */
  forbidden: boolean;
  /** The visibility that forbids it, for the doc comment. */
  hiddenBy?: "private" | "protected";
}

/**
 * Constructor signatures of a class, with a subclass that declares none
 * inheriting its superclass's, visibility included: TypeScript lets a subclass
 * of a `protected constructor` class declare a public one, but a subclass
 * without one stays as hidden as its parent. `protected` is not callable from
 * outside the hierarchy, which is all a Dart caller is.
 */
function constructorPlan(
  declaration: IRClass,
  context: EmitContext,
  fqn: string | undefined = context.currentFQN,
  seen = new Set<IRClass>(),
): ConstructorPlan {
  const owner: ConstructorOwner = { name: dartName(declaration), fqn, typeParams: declaration.typeParams };
  if (seen.has(declaration)) return { callable: [], owner, context, forbidden: false };
  seen.add(declaration);
  if (declaration.constructors.length > 0) {
    const callable = declaration.constructors.filter(
      (ctor) => ctor.visibility !== "private" && ctor.visibility !== "protected",
    );
    if (callable.length > 0) return { callable, owner, context, forbidden: false };
    // Private wins the label: a class with any private constructor is never extended.
    const hiddenBy = declaration.constructors.some((ctor) => ctor.visibility === "private")
      ? "private"
      : "protected";
    return { callable, owner, context, forbidden: true, hiddenBy };
  }
  if (!declaration.extends) return { callable: [], owner, context, forbidden: false };
  const target = heritageTarget(declaration.extends, context);
  if (target?.facet.ir.kind !== IRDeclKind.Class) return { callable: [], owner, context, forbidden: false };
  const parent = target.facet.ir as IRClass;
  return constructorPlan(
    parent,
    withSubstitution(context, parent.typeParams, declaration.extends.genericArgs, context),
    target.fqn,
    seen,
  );
}

// ---------------------------------------------------------------------------
// Declarations

export function emitClass(
  facet: SymbolFacet,
  context: EmitContext,
): EmittedDeclaration {
  const declaration = facet.ir as IRClass;
  const name = dartName(declaration);
  const segments = jsSegments(facet, context);
  // A route `@JS` cannot spell (HD-27): the annotation only types the class; constructors and statics reach it by js_util.
  const viaJsUtil = !isExpressiblePath(segments);
  const path = viaJsUtil ? typingPath(facet, context) : segments.join(".");
  const inner = withTypeParams(context, declaration.typeParams);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  const typeArgs = typeArguments(declaration.typeParams);
  factsOf(context.index).fqns.set(declaration, context.currentFQN ?? "");
  const heritage = renderHeritage(keptHeritage(declaration, context), inner, true);

  const sink: MemberSink = { body: [], extension: [], topLevel: [] };
  const scoped = memberContext(declaration, inner);
  const constructors = constructorPlan(declaration, scoped.context);
  const diagnostics: EmitDiagnostic[] = [];
  const through: ConstructThrough | undefined = viaJsUtil
    ? {
        sink,
        owner: { ownerDartName: name, ownerSegments: segments, context: scoped.context },
        type: `${name}${typeArgs}`,
      }
    : undefined;
  if (constructors.callable.length > 0) {
    const emitted = constructorLines(name, constructors.owner, constructors.callable, constructors.context, true, through);
    sink.body.push(...emitted.lines);
    diagnostics.push(...emitted.diagnostics);
  } else if (!constructors.forbidden) {
    sink.body.push(
      ...(through
        ? jsUtilConstructor(name, [], scoped.context, through)
        : [`  external ${name}();`]),
    );
  }
  // Dart wants a generative constructor behind every generative constructor of a subclass, and a class that
  // is all factories has none (`no_generative_constructors_in_superclass`). A Dart subclass of a class
  // constructed through js_util (HD-27) declares `external` constructors, or inherits the implicit one:
  // the class keeps a private one that is never called, and a subclass that declares none, and would
  // inherit the implicit one, gets its own.
  if (through && !constructors.forbidden) {
    const anchor = freshName("_", scoped.context.shadowed ?? new Set());
    sink.body.push(
      "  // Never called: lets a Dart subclass declare its own constructors, which the factories above do not.",
      "  // ignore: unused_element",
      `  external ${name}.${anchor}();`,
    );
  }
  if (constructors.forbidden && heritage.extendsClause && declaration.extends) {
    const target = heritageTarget(declaration.extends, inner);
    if (target && isFactoryOnly(target, inner)) {
      sink.body.push(
        `  // Its superclass ${target.facet.ir.name} has only factory constructors, so a generative one is declared here.`,
        `  external ${name}();`,
      );
    } else if (target && !hasZeroArgumentConstructor(target, inner)) {
      // The implicit constructor would call the superclass's with no
      // arguments, which it does not take (`no_default_super_constructor`):
      // a private external one replaces it, never called (PLN-010).
      sink.body.push(
        `  // Never called: ${target.facet.ir.name} has no constructor without arguments for an implicit one to call.`,
        "  // ignore: unused_element",
        `  external ${name}.${freshName("_", scoped.context.shadowed ?? new Set())}();`,
      );
    }
  }
  const options: MemberOptions = {
    ownerDartName: name,
    ownerJsPath: path,
    ownerSegments: segments,
    staticsViaJsUtil: viaJsUtil,
    context: scoped.context,
    inherited: scoped.inherited,
    staticContext: staticContextOf(declaration.typeParams, scoped.context),
  };
  emitMembers(declaration, sink, options);

  if (heritage.implemented.length > 0) {
    restateRequired(declaration, inner, scoped.context, options, sink);
  }
  emitIndexSignatures(declaration.indexSignatures, sink, inner);

  // A class TypeScript cannot construct is abstract, as an interface is (E-35):
  // Dart refuses `Name()`, instances from other APIs still bind, and a subclass
  // in any library still compiles (a private named constructor would not).
  const abstract = declaration.isAbstract || constructors.forbidden;
  const lines = [
    ...docs(declaration),
    ...(constructors.forbidden
      ? [`/// Not constructible from Dart: its TypeScript constructor is ${constructors.hiddenBy}.`]
      : []),
    ...droppedHeritageComment(heritage),
    jsAnnotation(path),
    ...(sink.body.length === 0
      ? [`${abstract ? "abstract " : ""}class ${name}${typeParams}${heritageText(heritage)} {}`]
      : [`${abstract ? "abstract " : ""}class ${name}${typeParams}${heritageText(heritage)} {`, ...sink.body, "}"]),
  ];
  appendExtension(lines, name, typeParams, typeArgs, sink.extension, context);
  lines.push(...sink.topLevel);
  return {
    lines,
    diagnostics: [
      ...heritageDiagnostics(name, heritage),
      ...diagnostics,
      ...(true ? nativeConflict(path, name) : []),
    ],
  };
}

/**
 * What a Dart class must restate because a supertype it implements requires it (D-48 rule 9). Members the
 * class declares under their own names, or inherits through `extends`, are already there; a member emitted
 * under another Dart name (an overload's `m_1`, a renamed `JS$m`) provides nothing under the plain name. Keyed
 * by role: a declared getter does not supply the setter an implemented property requires, and a nearer
 * read-only member does not hide the setter a farther writable one requires.
 */
function restateRequired(
  declaration: IRClass,
  inner: EmitContext,
  scoped: EmitContext,
  options: MemberOptions,
  sink: MemberSink,
): void {
  // Keyed by the Dart name each member is emitted under: an overload's `subscribe_1` does not provide `subscribe`.
  const provided = new Set<string>();
  const provide = (owner: IRClass | IRInterface) => {
    const own = (member: IRBindingName & { isStatic?: boolean }) => !member.isStatic;
    for (const property of owner.properties) {
      if (!own(property)) continue;
      provided.add(`get:${memberName(property, options.context.index)}`);
      if (!property.isReadonly) provided.add(`set:${memberName(property, options.context.index)}`);
    }
    for (const method of owner.methods) if (own(method)) provided.add(`method:${memberName(method, options.context.index)}`);
    for (const getter of owner.getAccessors) if (own(getter)) provided.add(`get:${memberName(getter, options.context.index)}`);
    for (const setter of owner.setAccessors) if (own(setter)) provided.add(`set:${memberName(setter, options.context.index)}`);
  };
  provide(declaration);
  for (const name of sink.partners ?? []) provided.add(`set:${name}`);
  const superclasses = new Set<IRClass | IRInterface>();
  for (let superclass = superclassOf(declaration, inner); superclass && !superclasses.has(superclass); superclass = superclassOf(superclass, inner)) {
    superclasses.add(superclass);
    provide(superclass);
    // A superclass restates what it implements, so those count as provided.
    for (const parent of keptHeritage(superclass, inner).implementsTypes) {
      const implemented = heritageTarget(parent, inner)?.facet.ir;
      if (implemented && (implemented.kind === IRDeclKind.Interface || implemented.kind === IRDeclKind.Class)) {
        provideDeep(implemented as IRClass | IRInterface, provide, inner);
      }
    }
  }
  for (const [key, chain] of options.inherited) {
    // One decision per Dart name: an overloaded superclass method emitted as `fire_1` leaves a supertype's `fire` required.
    const byName = new Map<string, InheritedMember[]>();
    for (const entry of chain) {
      if (entry.viaShape || isComputed(entry.member)) continue;
      const name = memberName(entry.member, options.context.index);
      byName.set(name, [...(byName.get(name) ?? []), entry]);
    }
    for (const live of byName.values()) {
      const getFrom = live.find((entry) => entry.kind === "property" || entry.kind === "getter");
      const setFrom = live.find(
        (entry) => (entry.kind === "property" && !(entry.member as IRProperties).isReadonly) || entry.kind === "setter",
      );
      const methodFrom = live.find((entry) => entry.kind === "method");
      const restatedFor = (entry: InheritedMember): MemberOptions => {
        // Written through the raw view only where the default one is not a subtype of it (a raw clause is `dynamic` where
        // TypeScript's default is `null`).
        const wanted = inheritedValueType(entry);
        const useRaw =
          entry.rawContext !== undefined &&
          wanted !== undefined &&
          emitType(wanted, entry.context) !== emitType(wanted, entry.rawContext) &&
          !provableSubtype(wanted, entry.context, wanted, entry.rawContext);
        return {
          ...options,
          context: { ...(useRaw ? entry.rawContext! : entry.context), shadowed: scoped.shadowed },
          inherited: new Map(),
          // Restated as the supertype has it in the output, which is not always as it declares it (RC2-010).
          genericsFrom: entry.kind === "method" ? genericsRoot(key, chain, inner) : undefined,
        };
      };
      const emitSet = (entry: InheritedMember, set: Partial<MemberSet>) => {
        const members: MemberSet = { properties: [], methods: [], getAccessors: [], setAccessors: [], ...set };
        emitMembers(members, sink, restatedFor(entry));
        provide(members as unknown as IRClass);
      };
      const named = (entry: InheritedMember) => memberName(entry.member, options.context.index);
      const needGet = getFrom !== undefined && !provided.has(`get:${named(getFrom)}`);
      const needSet = setFrom !== undefined && !provided.has(`set:${named(setFrom)}`);
      if (needGet && needSet && getFrom === setFrom && getFrom.kind === "property") {
        emitSet(getFrom, { properties: [getFrom.member as IRProperties] });
      } else {
        if (needGet) {
          emitSet(
            getFrom,
            getFrom.kind === "property"
              ? { properties: [{ ...(getFrom.member as IRProperties), isReadonly: true }] }
              : { getAccessors: [getFrom.member as IRGetAccessor] },
          );
        }
        if (needSet) {
          const parameter = setterParameter(setFrom);
          const member = setFrom.member;
          emitSet(setFrom, {
            setAccessors: [
              {
                name: member.name,
                ...(member.dartName ? { dartName: member.dartName } : {}),
                ...(member.jsName ? { jsName: member.jsName } : {}),
                parameter,
                isStatic: false,
                isAbstract: false,
              },
            ],
          });
        }
      }
      if (methodFrom && !provided.has(`method:${named(methodFrom)}`) && !provided.has(`get:${named(methodFrom)}`) && !provided.has(`set:${named(methodFrom)}`)) {
        emitSet(methodFrom, { methods: [methodFrom.member as IRMethod] });
      }
      // A concrete member a superclass supplies whose type Dart cannot relate to the member the supertype
      // requires (a degraded or `dynamic` type) is restated with the supertype's type.
      const fromSupertype = (entry: InheritedMember) => entry.owner !== declaration && !superclasses.has(entry.owner);
      for (const required of [
        live.find((entry) => (entry.kind === "property" || entry.kind === "getter") && fromSupertype(entry)),
        live.find((entry) => entry.kind === "method" && fromSupertype(entry)),
      ]) {
        if (!required) continue;
        const kinds = required.kind === "method" ? ["method"] : ["property", "getter"];
        const supplier = live.find((entry) => superclasses.has(entry.owner) && kinds.includes(entry.kind));
        const wanted = inheritedValueType(required);
        const supplied = supplier ? inheritedValueType(supplier) : undefined;
        if (!supplier || !wanted || !supplied) continue;
        if (provableSubtype(supplied, supplier.context, wanted, required.context)) continue;
        if (declaresOwn(declaration, key)) continue;
        const retyped: MemberOptions = { ...restatedFor(required), inherited: options.inherited };
        const members: MemberSet = { properties: [], methods: [], getAccessors: [], setAccessors: [] };
        if (required.kind === "method") members.methods = [required.member as IRMethod];
        else if (required.kind === "property") members.properties = [{ ...(required.member as IRProperties), isReadonly: true }];
        else members.getAccessors = [required.member as IRGetAccessor];
        emitMembers(members, sink, retyped);
      }
    }
  }
}

/** Whether `declaration` itself declares an instance member `key` under its own Dart name (the override chain types it). */
function declaresOwn(declaration: IRClass, key: string): boolean {
  const named = (member: IRBindingName & { isStatic?: boolean }) => !member.isStatic && jsName(member) === key;
  return [declaration.properties, declaration.methods, declaration.getAccessors, declaration.setAccessors].some((group) =>
    group.some(named),
  );
}

/** The parameter of a setter the chain offers, or the one a writable property implies. */
function setterParameter(entry: InheritedMember): IRParameter {
  if (entry.kind === "setter") return (entry.member as IRSetAccessor).parameter;
  const property = entry.member as IRProperties;
  return {
    name: "value",
    type: property.isOptional ? { ...property.type, isNullable: true } : property.type,
    isOptional: false,
    isRest: false,
  };
}

/**
 * Whether a Dart subclass's implicit constructor can call this class's with
 * no arguments: its generative constructor takes none, or it has the implicit
 * one itself. A class TypeScript forbids constructing keeps the implicit one
 * unless that would fail in turn (PLN-010).
 */
function hasZeroArgumentConstructor(
  target: { facet: SymbolFacet; fqn: string },
  context: EmitContext,
  seen = new Set<string>(),
): boolean {
  if (target.facet.ir.kind !== IRDeclKind.Class || seen.has(target.fqn)) return true;
  seen.add(target.fqn);
  const declaration = target.facet.ir as IRClass;
  const plan = constructorPlan(declaration, context, target.fqn);
  if (!plan.forbidden) {
    const first = plan.callable[0];
    return !first || first.parameters.every((parameter) => parameter.isOptional || parameter.isRest);
  }
  if (!declaration.extends) return true;
  const parent = heritageTarget(declaration.extends, context);
  if (!parent || isFactoryOnly(parent, context)) return true;
  return hasZeroArgumentConstructor(parent, context, seen);
}

/**
 * Whether a superclass is written as factories only (HD-27): its real path is not
 * an `@JS` path, and it can be constructed.
 */
function isFactoryOnly(target: { facet: SymbolFacet; fqn: string }, context: EmitContext): boolean {
  if (target.facet.ir.kind !== IRDeclKind.Class) return false;
  const segments = jsSegments(target.facet, { ...context, currentFQN: target.fqn });
  return !isExpressiblePath(segments) && !constructorPlan(target.facet.ir as IRClass, context, target.fqn).forbidden;
}

function typeArguments(typeParams: IRClass["typeParams"]): string {
  return typeParams.length > 0
    ? `<${typeParams.map((parameter) => dartName(parameter)).join(", ")}>`
    : "";
}

function appendExtension(
  lines: string[],
  name: string,
  typeParams: string,
  typeArgs: string,
  members: string[],
  context: EmitContext,
): void {
  if (members.length === 0) return;
  lines.push(`extension ${companion(context, `${name}Extension`)}${typeParams} on ${name}${typeArgs} {`, ...members, "}");
}

interface BagField {
  name: string;
  type: string;
  required: boolean;
}

/**
 * Named parameters of the `@anonymous` object-literal factory (js_facade_gen
 * §3.3/§3.5, `E-07`), own properties first then inherited ones. Returns
 * undefined when the interface is not a property bag. Renamed and computed
 * properties are omitted: the factory's parameter names become JavaScript
 * keys, so they must be the exact spelling.
 */
function propertyBag(
  declaration: IRInterface,
  context: EmitContext,
  seen = new Set<IRInterface>(),
): { fields: BagField[]; omitted: string[] } | undefined {
  if (seen.has(declaration)) return { fields: [], omitted: [] };
  seen.add(declaration);
  if (
    declaration.methods.some((method) => !method.isStatic) ||
    declaration.callSignatures.length > 0 ||
    declaration.constructSignatures.length > 0
  ) {
    return undefined;
  }
  const fields: BagField[] = [];
  const omitted: string[] = [];
  for (const property of declaration.properties) {
    if (property.isStatic) continue;
    if (isComputed(property) || isRenamed(property, context.index)) {
      omitted.push(property.name);
      continue;
    }
    fields.push({
      name: dartName(property),
      type: property.isOptional
        ? nullableType(property.type, context)
        : emitType(property.type, context),
      required: !property.isOptional,
    });
  }
  for (const parent of declaration.extends) {
    const target = heritageTarget(parent, context);
    // A host or unresolved parent (`extends Array<T>`) is not an object
    // literal, so a literal factory would construct the wrong thing (§14.5).
    if (!target || target.facet.ir.kind !== IRDeclKind.Interface) return undefined;
    const parentIR = target.facet.ir as IRInterface;
    const inherited = propertyBag(
      parentIR,
      withSubstitution(context, parentIR.typeParams, parent.genericArgs, context),
      seen,
    );
    if (!inherited) return undefined;
    for (const field of inherited.fields) {
      if (!fields.some((existing) => existing.name === field.name)) fields.push(field);
    }
    omitted.push(...inherited.omitted);
  }
  return { fields, omitted };
}

export function emitInterface(
  facet: SymbolFacet,
  context: EmitContext,
): EmittedDeclaration {
  const declaration = facet.ir as IRInterface;
  const name = dartName(declaration);
  const inner = withTypeParams(context, declaration.typeParams);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  const typeArgs = typeArguments(declaration.typeParams);
  const hasRuntimeBinding = facet.namespace === "both";

  // §3.6/§3.7: a callable interface is a function typedef — unless it refers
  // to itself, which no Dart typedef may; then it stays a class with `call`.
  if (isCallableOnly(declaration, facet) && !typedefCycle(facet, context)) {
    const signatures = declaration.callSignatures;
    if (signatures.length === 1) {
      const signature = signatures[0];
      const fnContext = withTypeParams(inner, signature.typeParams);
      return {
        lines: [
          ...docs(declaration),
          `typedef ${name}${typeParams} = ${emitType(signature.returnType, fnContext)} Function${emitTypeParams(signature.typeParams, fnContext)}(${formatParameters(signature.parameters, fnContext)});`,
        ],
        diagnostics: [],
      };
    }
    return {
      lines: [
        ...docs(declaration),
        `/// Overloaded TypeScript call signatures; Dart function types cannot overload.`,
        `typedef ${name}${typeParams} = Function;`,
      ],
      diagnostics: [],
    };
  }

  const segments = jsSegments(facet, context);
  const viaJsUtil = !isExpressiblePath(segments);
  const path = viaJsUtil ? typingPath(facet, context) : segments.join(".");
  factsOf(context.index).fqns.set(declaration, context.currentFQN ?? "");
  const heritage = renderHeritage(keptHeritage(declaration, context), inner, false);
  const sink: MemberSink = { body: [], extension: [], topLevel: [] };
  const scoped = memberContext(declaration, inner);

  const constructorDiagnostics: EmitDiagnostic[] = [];
  if (hasRuntimeBinding) {
    const owner: ConstructorOwner = { name, fqn: context.currentFQN, typeParams: declaration.typeParams };
    const emitted = constructorLines(
      name,
      owner,
      declaration.constructSignatures,
      scoped.context,
      false,
      viaJsUtil
        ? {
            sink,
            owner: { ownerDartName: name, ownerSegments: segments, context: scoped.context },
            type: `${name}${typeArgs}`,
          }
        : undefined,
    );
    sink.body.push(...emitted.lines);
    constructorDiagnostics.push(...emitted.diagnostics);
  } else {
    const bag = propertyBag(declaration, scoped.context);
    // An empty interface has nothing to construct (§3.1).
    if (bag && bag.fields.length + bag.omitted.length > 0) {
      const params = bag.fields.map(
        (field) => `${field.required ? "required " : ""}${field.type} ${field.name}`,
      );
      if (bag.omitted.length > 0) {
        sink.body.push(...commentLines("//", `Not settable through the factory: ${bag.omitted.join(", ")}`, "  "));
      }
      sink.body.push(
        `  external factory ${name}(${params.length > 0 ? `{${params.join(", ")}}` : ""});`,
      );
    }
  }
  const options: MemberOptions = {
    ownerDartName: name,
    ownerJsPath: path,
    ownerSegments: segments,
    staticsViaJsUtil: viaJsUtil,
    context: scoped.context,
    inherited: scoped.inherited,
    staticContext: staticContextOf(declaration.typeParams, scoped.context),
  };
  emitMembers(declaration, sink, options);
  // §3.8: a call signature alongside members becomes a `call` method. Dart
  // cannot overload, so only the first is bound.
  const [firstCall, ...otherCalls] = declaration.callSignatures;
  const hasCallMember = scoped.context.shadowed?.has("call");
  if (firstCall && !hasCallMember) {
    const fnContext = withTypeParams(scoped.context, firstCall.typeParams);
    sink.body.push(
      `  external ${emitType(firstCall.returnType, fnContext)} call${emitTypeParams(firstCall.typeParams, fnContext)}(${formatParameters(firstCall.parameters, fnContext)});`,
    );
    if (otherCalls.length > 0) {
      sink.body.push(`  // ${otherCalls.length} further call signature(s) omitted: Dart methods cannot overload.`);
    }
  }
  emitIndexSignatures(declaration.indexSignatures, sink, scoped.context);

  // `@anonymous` says the value is an object literal. A type-only interface
  // with a construct signature describes a constructor function instead, which
  // Dart cannot call through a type: it is bound as an opaque class at its own
  // path and the dropped construction is reported (HD-11). Without
  // `@anonymous` dart2js's native-name rule applies to it like any bound class.
  const constructible = hasRuntimeBinding ? undefined : constructSignatureOwner(declaration, scoped.context);
  const header = hasRuntimeBinding || constructible ? [jsAnnotation(path)] : ["@JS()", "@anonymous"];
  const opening = `abstract class ${name}${typeParams}${heritageText(heritage)}`;
  const lines = [
    ...docs(declaration),
    ...droppedHeritageComment(heritage),
    ...header,
    ...(sink.body.length === 0 ? [`${opening} {}`] : [`${opening} {`, ...sink.body, "}"]),
  ];
  appendExtension(lines, name, typeParams, typeArgs, sink.extension, context);
  lines.push(...sink.topLevel);
  return {
    lines,
    diagnostics: [
      ...heritageDiagnostics(name, heritage),
      ...constructorDiagnostics,
      ...(constructible
        ? [{
            code: "CONSTRUCT_SIGNATURE_UNSUPPORTED" as const,
            name,
            message:
              constructible === declaration
                ? `${name}: its construct signature is not bound; Dart cannot call a constructor through a type, so ${name} is an opaque class`
                : `${name}: the construct signature it inherits from ${constructible.name} is not bound; Dart cannot call a constructor through a type, so ${name} is an opaque class`,
          }]
        : []),
      ...(hasRuntimeBinding || constructible ? nativeConflict(path, name) : []),
    ],
  };
}

/**
 * The interface that supplies a construct signature to `declaration`: itself,
 * or the nearest interface it extends that has one (TypeScript inherits
 * construct signatures through `extends`). Undefined when there is none.
 */
function constructSignatureOwner(
  declaration: IRInterface,
  context: EmitContext,
  seen = new Set<IRInterface>(),
): IRInterface | undefined {
  if (declaration.constructSignatures.length > 0) return declaration;
  if (seen.has(declaration)) return undefined;
  seen.add(declaration);
  for (const parent of declaration.extends) {
    const target = heritageTarget(parent, context);
    if (target?.facet.ir.kind !== IRDeclKind.Interface) continue;
    const owner = constructSignatureOwner(target.facet.ir as IRInterface, context, seen);
    if (owner) return owner;
  }
  return undefined;
}

/** The element type of a rest parameter (`...parts: string[]`), `any` when unknown. */
function restOf(parameter: IRParameter): IRType {
  const type = parameter.type;
  if (type.kind === TypeKind.Array && type.elementType) return type.elementType;
  if (
    type.kind === TypeKind.TypeReference &&
    (type.name === "Array" || type.name === "ReadonlyArray") &&
    type.genericArgs?.length === 1
  ) {
    return type.genericArgs[0];
  }
  return { kind: TypeKind.Any, name: "any", isNullable: false };
}

/** A local variable name that no parameter of the member uses. */
function freshName(base: string, taken: ReadonlySet<string>): string {
  let name = base;
  for (let suffix = 2; taken.has(name); suffix++) name = `${base}${suffix}`;
  return name;
}

/**
 * Builds a typed Dart list from the JavaScript array `js_util` returns, or is
 * undefined when `type` needs none (not a list, or a list of `dynamic`).
 *
 * Why: an array that comes from JavaScript is a `List<dynamic>` to dart2js, and
 * `getProperty<List<String>>` on it fails the cast at run time (HD-23). The
 * array is requested as `List<dynamic>` and copied with `List<E>.from`, which
 * checks each element and yields a real, correctly typed JavaScript array: a
 * `List.cast` view would also read, but it is not a JavaScript array, so
 * handing it back to JavaScript (an argument, a setter) would pass an opaque
 * Dart object. The price is that the list is a snapshot, not the live array.
 * Nested lists are converted level by level.
 */
function typedList(
  type: IRType,
  context: EmitContext,
  taken: ReadonlySet<string>,
): ((expression: string) => string) | undefined {
  const shape = listElementOf(type, context);
  if (!shape) return undefined;
  const elementText = emitType(shape.element, shape.context);
  if (isTopLike(elementText, shape.context)) return undefined;
  const list = coreName("List", context);
  const item = freshName("item", taken);
  const inner = typedList(shape.element, shape.context, new Set([...taken, item]));
  if (!inner) return (expression) => `${list}<${elementText}>.from(${expression})`;
  const guarded = typeAdmitsNull(shape.element, shape.context) ? `${item} == null ? null : ` : "";
  return (expression) =>
    `<${elementText}>[for (final ${item} in ${expression}) ${guarded}${inner(item)}]`;
}

/**
 * A read of a member through `js_util`: `call(requested)` is the call asking
 * for `requested`. Lists are requested as `List<dynamic>` and converted
 * (`typedList`); everything else is requested as the member's own type.
 */
function typedRead(
  type: IRType,
  text: string,
  context: EmitContext,
  call: (requested: string) => string,
  taken: ReadonlySet<string>,
): { expression: string } | { statements: string[] } {
  const convert = typedList(type, context, taken);
  if (!convert) return { expression: call(text) };
  const requested = `${coreName("List", context)}<dynamic>`;
  if (!text.endsWith("?") && !typeAdmitsNull(type, context)) {
    return { expression: convert(call(requested)) };
  }
  const raw = freshName("raw", taken);
  return {
    statements: [
      `final ${raw} = ${call(`${requested}?`)};`,
      `return ${raw} == null ? null : ${convert(raw)};`,
    ],
  };
}

/** What every Dart object declares: an extension cannot declare a member of these names. */
const OBJECT_MEMBERS: ReadonlySet<string> = new Set(["hashCode", "noSuchMethod", "runtimeType", "toString"]);

/** The `js_util` functions an augmentation body calls by their bare names. */
const JS_UTIL_FUNCTIONS = ["callMethod", "getProperty", "setProperty"] as const;

/**
 * Where a member bound through `js_util` is written (HD-22, HD-26): its
 * indentation, the Dart expression for the JavaScript object it reads (`this`
 * in an extension, the owner's object for a static), the type scope its types
 * are written in, and the three `js_util` functions it calls, as import tokens.
 */
interface JsUtilSite {
  indent: string;
  receiver: string;
  scope: EmitContext;
  getProperty: string;
  setProperty: string;
  callMethod: string;
}

/**
 * The Dart expression for a static or enum member's owner (the class or enum
 * object), written once as a top-level getter of the owner's library, `_Owner$object`
 * (HD-26). The path is the owner's real one: through `--js-root` and the export
 * routes (HD-17) where there are any. When a segment is not a plain identifier
 * (a class exported as `"d-alias"`), the object is read from the longest valid
 * prefix by `js_util` (HD-27).
 */
function ownerObject(
  sink: { topLevel: string[]; ownerObject?: string },
  owner: { ownerDartName: string; ownerSegments: readonly string[]; context: EmitContext },
): string {
  if (sink.ownerObject) return sink.ownerObject;
  sink.ownerObject = objectAt(sink.topLevel, `_${owner.ownerDartName}$object`, owner.ownerSegments, owner.context);
  return sink.ownerObject;
}

/**
 * A Dart expression for the JavaScript object at `segments`: a top-level getter
 * named `name` bound by `@JS` when every segment is an identifier, otherwise the
 * longest valid prefix bound that way and the rest read key by key with
 * `js_util`. No segments is the global object itself.
 */
function objectAt(
  topLevel: string[],
  name: string,
  segments: readonly string[],
  context: EmitContext,
): string {
  if (segments.length === 0) return context.plan.importName("package:js/js_util.dart", "globalThis");
  context.plan.declare(name);
  let valid = 0;
  while (valid < segments.length && isPathSegment(segments[valid])) valid++;
  if (valid === segments.length) {
    topLevel.push(jsAnnotation(segments.join(".")), `external Object get ${name};`);
    return name;
  }
  const getProperty = context.plan.importName("package:js/js_util.dart", "getProperty");
  let object: string;
  if (valid > 0) {
    object = `${name}$root`;
    context.plan.declare(object);
    topLevel.push(jsAnnotation(segments.slice(0, valid).join(".")), `external Object get ${object};`);
  } else {
    object = context.plan.importName("package:js/js_util.dart", "globalThis");
  }
  for (const segment of segments.slice(valid)) object = `${getProperty}<Object>(${object}, ${dartString(segment)})`;
  topLevel.push(`Object get ${name} => ${object};`);
  return name;
}

function jsUtilSite(context: EmitContext, scope: EmitContext, indent: string, receiver: string): JsUtilSite {
  return {
    indent,
    receiver,
    scope,
    getProperty: context.plan.importName("package:js/js_util.dart", "getProperty"),
    setProperty: context.plan.importName("package:js/js_util.dart", "setProperty"),
    callMethod: context.plan.importName("package:js/js_util.dart", "callMethod"),
  };
}

/** A getter reading `binding`'s exact key; a list is converted to a typed one (`typedRead`). */
function jsUtilGetter(
  site: JsUtilSite,
  name: string,
  binding: IRBindingName,
  type: IRType | undefined,
  text: string,
  doc: { jsDoc?: string },
  key = jsName(binding),
): string[] {
  const call = (requested: string) => `${site.getProperty}<${requested}>(${site.receiver}, ${dartString(key)})`;
  // An enum member has no IR type, only the value type its members share: never a list.
  const read = type ? typedRead(type, text, site.scope, call, new Set()) : { expression: call(text) };
  const header = `${site.indent}${text} get ${name}`;
  return [
    ...docs(doc, site.indent),
    ...("expression" in read
      ? [`${header} => ${read.expression};`]
      : [`${header} {`, ...read.statements.map((line) => `${site.indent}  ${line}`), `${site.indent}}`]),
  ];
}

function jsUtilSetter(
  site: JsUtilSite,
  name: string,
  binding: IRBindingName,
  type: string,
  parameter: string,
  key = jsName(binding),
): string {
  return `${site.indent}set ${name}(${type} ${parameter}) => ${site.setProperty}(${site.receiver}, ${dartString(key)}, ${parameter});`;
}

/**
 * The parameters of a `js_util` call's Dart wrapper. Rest parameters are
 * polyfilled as optional positionals (`E-31`); a wrapper has a body, so an
 * optional parameter must admit null. `required` is how many leading names are
 * always passed; the rest are dropped from the call when unset.
 */
function jsUtilParameters(
  parameters: readonly IRParameter[],
  scope: EmitContext,
): { text: string; names: string[]; required: number } {
  const requiredParameters: string[] = [];
  const optionalParameters: string[] = [];
  const names: string[] = [];
  const allocated = signatureParameterNames(parameters);
  parameters.forEach((parameter, position) => {
    if (parameter.isRest) {
      const element = restOf(parameter);
      for (const name of allocated[position]) {
        names.push(name);
        optionalParameters.push(`${nullableType(element, scope)} ${name}`);
      }
      return;
    }
    const name = allocated[position][0];
    names.push(name);
    if (parameter.isOptional || optionalParameters.length > 0) {
      optionalParameters.push(`${nullableType(parameter.type, scope)} ${name}`);
    } else {
      requiredParameters.push(`${emitType(parameter.type, scope)} ${name}`);
    }
  });
  const text = [
    ...(requiredParameters.length > 0 ? [requiredParameters.join(", ")] : []),
    ...(optionalParameters.length > 0 ? [`[${optionalParameters.join(", ")}]`] : []),
  ].join(", ");
  return { text, names, required: requiredParameters.length };
}

/**
 * A method calling `key` on the receiver. Rest parameters are polyfilled as
 * optional positionals (`E-31`); the arguments are collected in order and
 * trailing unset optionals dropped, because JavaScript must see exactly the
 * arguments given. The method has a body here, so an optional parameter must
 * admit null.
 */
function jsUtilMethod(
  site: JsUtilSite,
  name: string,
  method: JsUtilCallable,
  key: string,
): string[] {
  const { indent } = site;
  const inner = withTypeParams(site.scope, method.typeParams);
  const returnType = emitType(method.returnType, inner);
  const { text: parameters, names, required } = jsUtilParameters(method.parameters, inner);
  const signature = `${returnType} ${name}${emitTypeParams(method.typeParams, inner)}(${parameters})`;
  const returns = method.returnType.kind === TypeKind.Void ? "" : "return ";
  const call = (requested: string) => `${site.callMethod}<${requested}>(${site.receiver}, ${dartString(key)}, `;
  // A parameter can be called `args` too: the collected list must not take its name.
  const args = freshName("args", new Set(names));
  const taken = new Set([...names, args]);
  const lines = [...docs(method, indent)];
  if (required === names.length) {
    const read = typedRead(
      method.returnType,
      returnType,
      inner,
      (requested) => `${call(requested)}[${names.join(", ")}])`,
      taken,
    );
    if ("expression" in read) lines.push(`${indent}${signature} => ${read.expression};`);
    else lines.push(`${indent}${signature} {`, ...read.statements.map((line) => `${indent}  ${line}`), `${indent}}`);
  } else {
    const read = typedRead(method.returnType, returnType, inner, (requested) => `${call(requested)}${args})`, taken);
    lines.push(
      `${indent}${signature} {`,
      `${indent}  final ${args} = <Object?>[${names.join(", ")}];`,
      `${indent}  while (${args}.length > ${required} && ${args}.last == null) {`,
      `${indent}    ${args}.removeLast();`,
      `${indent}  }`,
      ...("expression" in read
        ? [`${indent}  ${returns}${read.expression};`]
        : read.statements.map((line) => `${indent}  ${line}`)),
      `${indent}}`,
    );
  }
  return lines;
}

/** What `jsUtilMethod` reads of a method or a function. */
type JsUtilCallable = Pick<IRMethod, "typeParams" | "parameters" | "returnType" | "jsDoc">;

/**
 * A global declaration that adds members to a lib type the backend lowers to a
 * Dart SDK type, or to the generated `JSDate` for `Date` (HD-22, HD-23, HD-24):
 *
 *     interface Window { myProp: string; ping(n?: number): boolean }
 *     interface Array<T> { second(): T }
 *
 * merges with the host library's declaration in TypeScript. Dart cannot reopen
 * an SDK class, so the members become an extension on it (`extension
 * ArrayAugment<T> on List<T>`), reaching the JavaScript object through
 * `js_util` because an SDK type is not an interop class. The type itself stays
 * the SDK's everywhere (`ProgramIndex`). The declaration is an interface, or
 * the class the semantic pass made from the interface and its value companion
 * (`declare var Window: { new (): Window; … }`), whose static members and
 * constructors are reported with the rest. What an extension cannot carry
 * (call, construct and index signatures, statics, heritage, computed names) is
 * reported, one diagnostic each.
 */
export function emitAugmentation(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRInterface | IRClass;
  const mapped = sdkMapping(declaration.hostAugmentation!)!;
  const name = companion(context, `${dartName(declaration)}Augment`);
  const diagnostics: EmitDiagnostic[] = [];
  // Where the extended type comes from, for messages: `Window (dart:html)`, or
  // the `JSDate` the backend generates.
  const mappedLabel =
    mapped.library === GENERATED_LIBRARY ? `${mapped.name} (generated)` : `${mapped.name} (${mapped.library})`;
  const unsupported = (what: string) =>
    diagnostics.push({
      code: "AUGMENTATION_MEMBER_UNSUPPORTED",
      name: declaration.name,
      message: `${declaration.name}: ${what} cannot be added to ${mappedLabel} and is not bound`,
    });

  // The extension's own members are in scope in its body, so a member named
  // like a dart:core type, or like a `js_util` function the body calls, must
  // not capture its uses there. An extension also cannot declare what every
  // Dart object already does (`toString`), so those members are reported.
  const memberNames = new Set<string>();
  const members = [
    ...declaration.properties,
    ...declaration.getAccessors,
    ...declaration.setAccessors,
    ...declaration.methods,
  ].filter((member) => !isComputed(member) && !member.isStatic);
  const ofObject = (member: IRBindingName) => OBJECT_MEMBERS.has(dartName(member));
  for (const member of members) if (!ofObject(member)) memberNames.add(dartName(member));
  for (const name of JS_UTIL_FUNCTIONS) if (memberNames.has(name)) context.plan.declare(name);
  const scope: EmitContext = { ...withTypeParams(context, declaration.typeParams), shadowed: memberNames };

  // The SDK type's own type arguments are the leading type parameters of the
  // lib type (`Array<T>` → `List<T>`); a platform class has none, and then the
  // type parameters only serve the members' signatures.
  const typeArguments = Array.from({ length: mapped.typeArgs }, (_, index) => {
    const parameter = declaration.typeParams[index];
    return parameter ? (parameter.dartName ?? parameter.name) : "dynamic";
  });
  const sdkType =
    mapped.library === GENERATED_LIBRARY
      ? dateSupport(context)
      : mapped.library === "dart:core"
        ? coreName(mapped.name, context)
        : context.plan.importName(mapped.library, mapped.name);
  const receiver = typeArguments.length > 0 ? `${sdkType}<${typeArguments.join(", ")}>` : sdkType;

  const site = jsUtilSite(context, scope, "  ", "this");

  const body: string[] = [];
  const declaredByObject = (member: IRBindingName) => {
    if (!ofObject(member)) return false;
    unsupported(`member ${jsName(member)}, which every Dart object declares,`);
    return true;
  };
  for (const property of declaration.properties) {
    if (isComputed(property)) {
      unsupported(`computed member ${jsName(property)}`);
      continue;
    }
    if (property.isStatic) {
      unsupported(`static member ${jsName(property)}`);
      continue;
    }
    if (declaredByObject(property)) continue;
    const type = propertyType(property, scope);
    body.push(...jsUtilGetter(site, dartName(property), property, property.type, type, property));
    if (!property.isReadonly) body.push(jsUtilSetter(site, dartName(property), property, type, "value"));
  }
  for (const accessor of declaration.getAccessors) {
    if (isComputed(accessor) || accessor.isStatic) {
      unsupported(`${accessor.isStatic ? "static " : "computed "}accessor ${jsName(accessor)}`);
      continue;
    }
    if (declaredByObject(accessor)) continue;
    body.push(...jsUtilGetter(site, dartName(accessor), accessor, accessor.type, emitType(accessor.type, scope), accessor));
  }
  for (const accessor of declaration.setAccessors) {
    if (isComputed(accessor) || accessor.isStatic) {
      unsupported(`${accessor.isStatic ? "static " : "computed "}accessor ${jsName(accessor)}`);
      continue;
    }
    if (declaredByObject(accessor)) continue;
    body.push(
      jsUtilSetter(site, dartName(accessor), accessor, emitType(accessor.parameter.type, scope), parameterName(accessor.parameter)),
    );
  }
  for (const method of declaration.methods) {
    if (isComputed(method) || method.isStatic) {
      unsupported(`${method.isStatic ? "static " : "computed "}method ${jsName(method)}`);
      continue;
    }
    if (declaredByObject(method)) continue;
    body.push(...jsUtilMethod(site, dartName(method), method, jsName(method)));
  }
  if (declaration.kind === IRDeclKind.Class) {
    for (const constructor of declaration.constructors) {
      void constructor;
      unsupported("a construct signature");
    }
  } else {
    for (const signature of declaration.callSignatures) {
      void signature;
      unsupported("a call signature");
    }
    for (const signature of declaration.constructSignatures) {
      void signature;
      unsupported("a construct signature");
    }
  }
  for (const signature of declaration.indexSignatures) {
    void signature;
    unsupported("an index signature");
  }
  const heritage =
    declaration.kind === IRDeclKind.Class
      ? [declaration.extends, ...declaration.implements].filter((type): type is IRType => type !== undefined)
      : declaration.extends;
  if (heritage.length > 0) unsupported("an extends clause");

  const lines =
    body.length === 0
      ? commentLines("//", `${declaration.name} adds nothing Dart can express to ${mappedLabel}.`)
      : [
          ...commentLines(
            "///",
            `Members this project adds to \`${mapped.name}\` (${mapped.library === GENERATED_LIBRARY ? "generated" : mapped.library}), which TypeScript merges into the host type.`,
          ),
          `extension ${name}${emitTypeParams(declaration.typeParams, scope)} on ${receiver} {`,
          ...body,
          "}",
        ];
  return { lines, diagnostics };
}

export function emitFunction(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRFunction;
  const inner = withTypeParams(context, declaration.typeParams);
  const segments = jsSegments(facet, context);
  if (!isExpressiblePath(segments)) {
    // A function reached through a segment `@JS` cannot spell (HD-27): called on its parent object by key.
    const name = dartName(declaration);
    const topLevel: string[] = [];
    const object = objectAt(topLevel, `_${name}$object`, segments.slice(0, -1), context);
    const site = jsUtilSite(context, context, "", object);
    return {
      lines: [...jsUtilMethod(site, name, declaration, segments[segments.length - 1]), ...topLevel],
      diagnostics: [],
    };
  }
  return {
    lines: [
      ...docs(declaration),
      jsAnnotation(segments.join(".")),
      `external ${emitType(declaration.returnType, inner)} ${dartName(declaration)}${emitTypeParams(declaration.typeParams, inner)}(${formatParameters(declaration.parameters, inner)});`,
    ],
    diagnostics: [],
  };
}

/** Variables as getter/setter pairs; getter only for `const` (§1, `E-05`). */
export function emitVariable(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRVariable;
  const name = dartName(declaration);
  const type = emitType(declaration.type, context);
  const mutable = !declaration.isConst && declaration.declarationKind !== "const";
  const segments = jsSegments(facet, context);
  if (!isExpressiblePath(segments)) {
    // Read and written on its parent object by key (HD-27).
    const key = segments[segments.length - 1];
    const topLevel: string[] = [];
    const object = objectAt(topLevel, `_${name}$object`, segments.slice(0, -1), context);
    const site = jsUtilSite(context, context, "", object);
    return {
      lines: [
        ...jsUtilGetter(site, name, declaration, declaration.type, type, declaration, key),
        ...(mutable ? [jsUtilSetter(site, name, declaration, type, "value", key)] : []),
        ...topLevel,
      ],
      diagnostics: [],
    };
  }
  const annotation = jsAnnotation(segments.join("."));
  const lines = [...docs(declaration), annotation, `external ${type} get ${name};`];
  if (mutable) lines.push(annotation, `external set ${name}(${type} value);`);
  return { lines, diagnostics: [] };
}

export function emitTypeAlias(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IRTypeAlias;
  const name = dartName(declaration);
  const inner = withTypeParams(context, declaration.typeParams);
  const typeParams = emitTypeParams(declaration.typeParams, inner);
  if (declaration.type.kind === TypeKind.Unsupported) {
    const original = declaration.type.originalText;
    return {
      lines: [
        ...docs(declaration),
        ...(original ? commentLines("///", `Unrepresentable in Dart: ${codeSpan(original)}`) : []),
        `typedef ${name}${typeParams} = dynamic;`,
      ],
      diagnostics: [],
    };
  }
  // A typedef may not refer to itself, directly or through other typedefs;
  // TypeScript's recursive aliases have no Dart spelling.
  if (typedefCycle(facet, context)) {
    const original = declaration.type.originalText ?? declaration.name;
    return {
      lines: [
        ...docs(declaration),
        ...commentLines("///", `Recursive TypeScript alias ${codeSpan(original)}; Dart typedefs cannot refer to themselves.`),
        `typedef ${name}${typeParams} = dynamic;`,
      ],
      diagnostics: [],
    };
  }
  const unionDisplay = aliasUnionDisplay(declaration.type, inner);
  if (unionDisplay) {
    return {
      lines: [
        ...docs(declaration),
        ...commentLines("///", `A JavaScript union of ${codeSpan(unionDisplay)}; Dart has no union types.`),
        `typedef ${name}${typeParams} = dynamic;`,
      ],
      diagnostics: [],
    };
  }
  if (declaration.type.kind === TypeKind.Function) {
    // A named function typedef keeps parameter names (§5.12), and its nullability:
    // `((x: T) => void) | null` is `void Function(T x)?`, which use sites already
    // treat as admitting null (`aliasLowering`).
    const fn = declaration.type;
    const fnContext = withTypeParams(inner, fn.typeParams);
    return {
      lines: [
        ...docs(declaration),
        `typedef ${name}${typeParams} = ${fn.returnType ? emitType(fn.returnType, fnContext) : "void"} Function${emitTypeParams(fn.typeParams, fnContext)}(${formatParameters(fn.parameters ?? [], fnContext)})${fn.isNullable ? "?" : ""};`,
      ],
      diagnostics: [],
    };
  }
  const target = emitType(declaration.type, inner);
  return {
    lines: [...docs(declaration), `typedef ${name}${typeParams} = ${target};`],
    diagnostics: [],
  };
}

function enumMemberValue(member: IREnumMember): string | number | undefined {
  const initializer = member.initializer;
  if (initializer.kind === "number" || initializer.kind === "string") return initializer.value;
  return initializer.computedValue;
}

function dartLiteral(value: string | number): string | undefined {
  if (typeof value === "string") return dartString(value);
  if (!Number.isFinite(value)) return undefined;
  return Object.is(value, -0) ? "0" : String(value);
}

/**
 * Runtime enums are uninstantiable classes of static getters with one value
 * type (§7, `E-06`). Const enums have no runtime object, so their members are
 * compile-time constants instead (`P-16`).
 */
export function emitEnum(facet: SymbolFacet, context: EmitContext): EmittedDeclaration {
  const declaration = facet.ir as IREnum;
  const name = dartName(declaration);
  const valueType = enumValueType(declaration);
  const diagnostics: EmitDiagnostic[] = [];
  const body: string[] = [];
  const topLevel: string[] = [];
  const segments = jsSegments(facet, context);
  // A route `@JS` cannot spell (HD-27): the annotation only types the enum, every member reads its object.
  const viaJsUtil = !isExpressiblePath(segments);
  const path = viaJsUtil ? typingPath(facet, context) : segments.join(".");

  if (declaration.isConst) {
    for (const member of declaration.members) {
      const value = enumMemberValue(member);
      const literal = value === undefined ? undefined : dartLiteral(value);
      if (literal === undefined) {
        body.push(...commentLines("//", `${member.name}: no compile-time value`, "  "));
        diagnostics.push({
          code: "CONST_ENUM_MEMBER_WITHOUT_VALUE",
          name,
          message: `${name}.${jsName(member)} has no compile-time value and is omitted`,
        });
        continue;
      }
      body.push(...docs(member, "  "), `  static const ${valueType} ${dartName(member)} = ${literal};`);
    }
    return {
      lines: [
        ...docs(declaration),
        "/// A TypeScript `const enum`: inlined at compile time, with no JavaScript object.",
        ...(body.length === 0 ? [`abstract class ${name} {}`] : [`abstract class ${name} {`, ...body, "}"]),
      ],
      diagnostics,
    };
  }

  const owner: MemberSink = { body: [], extension: [], topLevel };
  for (const member of declaration.members) {
    if (isRenamed(member, context.index) || viaJsUtil) {
      if (!viaJsUtil && isPathSegment(jsName(member))) {
        topLevel.push(
          jsAnnotation(`${path}.${jsName(member)}`),
          `external ${valueType} get ${companion(context, `${name}_${dartName(member)}`)};`,
        );
        continue;
      }
      // A key that is not a path segment (`light-blue`, `16`, `a.b`), or any member of an enum whose own path is
      // not an `@JS` path: read through the enum object (HD-26, HD-27).
      const accessor = companion(context, `${name}_${dartName(member)}`);
      context.plan.declarePublic(accessor);
      const site = jsUtilSite(context, context, "", ownerObject(owner, { ownerDartName: name, ownerSegments: segments, context }));
      topLevel.push(...jsUtilGetter(site, accessor, member, undefined, valueType, {}));
      continue;
    }
    body.push(...docs(member, "  "), `  external static ${valueType} get ${dartName(member)};`);
  }
  return {
    lines: [
      ...docs(declaration),
      jsAnnotation(path),
      ...(body.length === 0 ? [`abstract class ${name} {}`] : [`abstract class ${name} {`, ...body, "}"]),
      ...topLevel,
    ],
    diagnostics,
  };
}

export function emitAnonymousDefault(facet: SymbolFacet): EmittedDeclaration {
  const kind = facet.ir.kind === IRDeclKind.Class ? "class" : "function";
  return {
    lines: [
      `// Skipped: anonymous default-exported ${kind}. It has no JavaScript name a package:js binding could address.`,
    ],
    diagnostics: [
      {
        code: "ANONYMOUS_DEFAULT_NOT_BOUND",
        name: "default",
        message: `Anonymous default-exported ${kind} is not addressable through package:js`,
      },
    ],
  };
}

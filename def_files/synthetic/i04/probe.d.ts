// I-04: a declaration written with an initializer instead of a type annotation keeps
// the type the TypeScript checker gives it (bool, String, num, the enum) instead of a
// bare `dynamic` (package:js) or `JSAny?` (js_interop). One shape per declaration kind
// that can lack an annotation and take its type from an initializer (I04-2); the shapes
// come from pixi.js, three.js and tone. The `let`/`var` and parameter-default sites are
// TypeScript errors in a declaration file (TS1039, TS2371) but the pipeline parses them
// anyway; test/decl/inferred-types.test.ts pins those two.

export enum Kind { A, B }

export interface Flag { readonly canBundle: boolean }

export declare class Widget {
  readonly canBundle = true;
  readonly label = "widget";
  readonly count = 10;
  readonly delta = -5;
  readonly kind = Kind.A;
  static readonly VERSION = "1.0";
  static readonly LIMIT = 42;
  // Neither an annotation nor an initializer: stays what it is today.
  unannotated;
}

// pixi.js's INVALID_IMPLEMENTATION_OVERRIDE case: a supertype declares the member
// `boolean`, the class initializes it with a literal.
export declare class Base implements Flag {
  readonly canBundle = true;
}

export declare const LIMIT = 10;
declare const internal = "x";
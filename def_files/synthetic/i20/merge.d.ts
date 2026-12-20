// I-20: an interface merged with a class of one name is one Dart type.
// Every shape here was two Dart types (`Box` + `Box_2`) before the fix: the
// class/interface merge refused type-parameter lists that TypeScript merges.
// See def_files/synthetic/i20/README.md.

// The issue's reproduction: the interface has no type parameters, the class's
// one defaults, and a subclass extends the merged type.
export interface Box { tag: string }
export declare class Box<T = unknown> { constructor(); value: T }
export declare class Crate extends Box { size: number }

// pixi.js's `Container`: the interface's type parameter has no default the
// class's has, so the lists differ only in that default.
export interface Layer<C> { label: C }
export declare class Layer<C = string> { depth: C }

// Heritage from both declarations: the class extends one type, the merged
// interface extends another, and each half's members arrive.
export interface Origin { origin: string }
export interface Tagged { tag2: string }
export declare class Holds extends Origin { held: number }
export interface Holds extends Tagged { note: string }

// A merged interface plus class plus namespace is one type with the
// namespace's members beside them.
export interface Counted { count: number }
export declare class Counted { constructor(); total: number }
export namespace Counted { export const step = 2; }

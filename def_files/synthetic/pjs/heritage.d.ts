// D-48 rule 2: heritage Dart forbids. A supertype that reaches the type (through Partial), a second set of type
// arguments for one generic type, an implemented class that is already the extended one, and an Array supertype
// a concrete class or an array-like type with List's own members cannot implement are left out.
export interface StyleOptions extends Partial<Style> {
  size?: number;
}
export declare class Style implements StyleOptions {
  size: number;
}
export interface Owner<T> {
  owned: T;
}
export interface OfNumber extends Owner<number> {}
export interface Both extends OfNumber, Owner<string> {}
export declare class Parent {}
export declare class Merged extends Parent {}
export interface Merged extends Parent {}
export interface Table<T> extends Array<T> {
  columns: string[];
}
export interface Counted<T> extends Array<T> {
  length: number;
}
export declare class Concrete extends Array<number> {
  extra: number;
}

// RC2-011 (D-48 rule 6): a type argument is within a bound only if Dart can prove it: a nullable one never is, one
// that comes from a default is checked like a written one, and so are the type arguments of the argument.
export interface Base {
  a: number;
}
export interface Like {
  a: number;
}
export interface Dog extends Base {
  b: number;
}
export interface Cat extends Base {
  c: number;
}
export type Maybe = Base | null;
export interface Inner<T extends Base> {
  v: T;
}
export interface Box<T extends Base> {
  v: T;
  n: Inner<T | null>;
}
export interface Other {
  b: string;
}
export interface Pair<U, T extends Base = Other> {
  u: U;
  t: T;
}
export interface Chained<T extends Base, U extends Like = T> {
  t: T;
  u: U;
}
export interface Nested<T extends Base, U = LikeHolder<T>> {
  t: T;
  u: U;
}
export interface LikeHolder<X extends Like> {
  x: X;
}
export interface Callback<T, U = (x: T) => T> {
  u: U;
}
export declare class Klass<U, T extends Base = any> {
  t: T;
  u: U;
}
export declare class Ext extends Klass<string> {}
export declare function useNullable(b: Box<Base | null>): void;
export declare function useAlias(b: Box<Maybe>): void;
export declare function useParameter<T extends Base>(b: Box<T | undefined>): Box<T>;
export declare function useDefault(p: Pair<string>): void;
export declare function useChained(p: Chained<Dog>): void;
export declare function useNested(p: Nested<Dog>): void;
export declare function useCallback(p: Callback<string>): void;
export interface Gen<T> {
  g: T;
}
export interface CatGen extends Gen<Cat> {}
export interface DogGen extends Gen<Dog> {}
export interface NeedsDogGen<T extends Gen<Dog>> {
  c: T;
}
export declare function useArguments(a: NeedsDogGen<Gen<Cat>>, b: NeedsDogGen<CatGen>, c: NeedsDogGen<DogGen>, d: NeedsDogGen<Gen<any>>): void;
// A bound that names its own parameter.
export interface Tree<T extends Tree<T>> {
  self: T;
  kids: Tree<T>[];
}
export declare class Leaf implements Tree<Leaf> {
  self: Leaf;
  kids: Tree<Leaf>[];
}
export declare function anyTree(t: Tree<any>): void;

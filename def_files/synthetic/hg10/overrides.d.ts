// RC2-010 (D-61): Dart matches an override's type parameters, in number and in bounds, against what the overridden
// method has in the output, which the chain above it decided, not against what the nearest class declares.
export interface Box {
  a: number;
}
export declare class Chain {
  f<T extends number>(x: T): T;
}
export declare class ChainMid extends Chain {
  f<T extends Box>(x: T): T;
}
export declare class ChainLeaf extends ChainMid {
  f<T extends Box>(x: T): T;
}
export interface Animal {
  a: number;
}
export interface Dog extends Animal {
  b: number;
}
export interface Kennel<K extends Dog> {
  k: K;
}
// Two kept bounds that differ, and none over a kept one; a type that needed the narrower bound is widened with it.
export declare class Base2 {
  g<T extends Animal>(x: T): T;
  h<T extends Animal>(x: T): T;
  w<T extends Animal>(x: T): any;
}
export declare class Sub2 extends Base2 {
  g<T extends Dog>(x: T): T;
  h<T>(x: T): T;
  w<T extends Dog>(x: T): Kennel<T>;
}
export declare class Leaf2 extends Sub2 {
  g<T extends Dog>(x: T): T;
  h<T>(x: T): T;
  w<T extends Dog>(x: T): Kennel<T>;
}
// The number of type parameters comes from the top of the chain as well.
export declare class Count {
  id<T>(x: T): T;
  m<T extends Dog>(x: T): T;
}
export declare class CountMid extends Count {
  id(x: string): string;
  m<T extends string, U>(x: T, y?: U): T;
}
export declare class CountLeaf extends CountMid {
  id(x: string): string;
  m(x: Dog): any;
}
// Overloads between two overrides are in the extension: they are not what the leaf overrides.
export declare class Plain {
  f<T extends Dog>(x: T): T;
}
export declare class Overloaded extends Plain {
  f<T>(x: T, y: number): T;
  f<T>(x: T, y: string): T;
}
export declare class Under extends Overloaded {
  f<T extends Dog>(x: T): T;
}
// A bound that names the class itself, without arguments, is a comment there and a bound in the class above it.
export declare class Finder {
  find<U extends Crate>(x: U): U;
}
export declare class Crate<T = string> extends Finder {
  v: T;
  find<U extends Crate>(x: U): U;
  own<U extends Crate>(x: U): U;
}
export declare class SmallCrate extends Crate<number> {
  find<U extends Crate>(x: U): U;
  own<U extends Crate>(x: U): U;
}
// Bounds seen through the type arguments of the extends clause, written and raw.
export interface Holder<T> {
  v: T;
}
export declare class Generic<T> {
  f<U extends Holder<T>>(x: U): U;
}
export declare class OfString extends Generic<string> {
  f<U extends Holder<string>>(x: U): U;
}
export declare class OfAny extends OfString {
  f<U extends Holder<any>>(x: U): U;
}
export declare class Defaulted<T = string> {
  f<U extends Holder<T>>(x: U): U;
}
export declare class Raw extends Defaulted {
  f<U extends Holder<string>>(x: U): U;
}
// A supertype whose method no override can match together with the class's own chain is left out.
export interface NeedsDog {
  g<T extends Dog>(x: T): T;
}
export declare class Both extends Base2 implements NeedsDog {
  g<T extends Dog>(x: T): T;
}
// A member a class restates for an interface is the one the interface has in the output.
export interface Top {
  r<T extends number>(x: T): T;
}
export interface Middle extends Top {
  r<T extends Dog>(x: T): T;
}
export declare class Restating implements Middle {
  z: number;
}

// D-48 rule 6: a heritage written as an alias is the type the alias names; a type argument Dart cannot prove is
// within its parameter's bound (a `dynamic` included) is the bound; an enum bound is a comment; a clause written
// without type arguments is raw.
export interface Base {
  x: number;
}
export type Alias = Base;
export interface WithAlias extends Alias {
  y: number;
}
export declare class Bounded<O extends Alias> {
  o: O;
}
export declare class Fine extends Bounded<WithAlias> {}
export declare class Wide extends Bounded<string | number> {}
export declare enum Option {
  a,
  b,
}
export interface Slot<K extends Option, V> {
  k: K;
  v: V;
}
export interface Holder {
  slot: Slot<Option.a, string>;
}
export interface Events<C extends Kid> {
  child: C;
}
export declare class Container<C extends Kid = Kid> {
  events: Events<C>;
  children: C[];
}
export type Kid = Container;
export declare class System<I = null, D = string> {
  init?: (options: I) => void;
  data?: D;
}
export declare class Impl implements System {
  init?: null;
  data?: number;
}

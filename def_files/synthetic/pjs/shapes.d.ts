// D-48 rule 5: a class that provides a shape's members stays assignable to it, with `covariant` where its writable
// member differs from the shape's. Where the differing member belongs to a superclass that cannot carry
// `covariant`, the edge is left out (HERITAGE_SHAPE_DROPPED).
export interface Sized {
  width?: number;
  height?: number;
}
export declare class Box {
  width: number;
  height: number;
  depth: number;
}
export declare class Crate extends Box {
  label: string;
}
export interface Tagged {
  width?: number;
  tag?: string;
}
export declare class Plain {
  width: number;
  unrelated: boolean;
}
export declare class Labelled extends Plain {
  tag: string;
}

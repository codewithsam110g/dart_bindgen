// RC2-015 (D-48 rule 2): TypeScript rejects a class that extends itself through others (TS2506), and dart_bindgen
// reads the declaration all the same: the clauses of the cycle are left out. A class that only extends one of them
// keeps its clause, and so do the classes of a cycle that an implements clause closes.
export declare class A extends B {
  x: number;
}
export declare class B extends C {
  y: number;
}
export declare class C extends A {
  z: number;
}
export declare class Outside extends A {
  w: number;
}
export declare class P extends Q {
  p: number;
}
export declare class Q implements R {
  p: number;
  q: number;
}
export interface R extends P {}

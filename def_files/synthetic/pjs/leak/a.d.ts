// D-48 rule 8: a typedef minted for a type Dart cannot write (a conditional type) is declared by the library that
// wrote it; a default type argument borrowed by another library imports it.
export interface Box<T extends string = string, V = T extends "a" ? 1 : 2> {
  value: V;
  tag: T;
}
export declare class Parent {
  draw(geometry: Box, feature: import("./b").Link, index?: number): void;
}

export interface A {
  toString(): string;
}
export interface B {
  JS$toString: string;
}
export interface C extends A, B {}
export interface D extends C {
  size: number;
}
export declare class Named {
  toString(): string;
}
export declare class Kind extends Named {
  static toString(): string;
}
export declare const both: C;
export declare const below: D;

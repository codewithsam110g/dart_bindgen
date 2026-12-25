export interface Base {
  a: number;
}
export interface Box<T extends Base> {
  v: T;
}
export declare function make(b: Box<string>): void;
export declare const made: Box<string>;
export declare class Kept<T extends Box<string>> {
  v: T;
}
export declare function unchanged(b: Box<Base>): void;

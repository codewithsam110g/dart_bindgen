type Text = string;
type ListOf<T> = T[];
/** Two members of one name, one on the class and one on its objects (RC2-007). */
export declare class StaticAndInstance {
  static tag: number;
  static count: number;
  count: number;
}
export interface StaticAndInstance {
  tag: string;
  extra: string;
}
/** What TypeScript ignores between the halves: `public`, an alias, `Array<T>`, a union's order, parameter names, `undefined` on an optional property. */
export declare class Spelled<T extends Text = Text> {
  public x: number;
  public describe(): string;
  text: Text;
  list: Array<string>;
  names: ListOf<string>;
  either: string | number;
  callback: (a: number) => void;
  maybe?: number;
  value: T;
}
export interface Spelled<T extends string = string> {
  x: number;
  describe(): string;
  text: string;
  list: string[];
  names: string[];
  either: number | string;
  callback: (b: number) => void;
  maybe?: number | undefined;
  merged: T;
}
/** An accessor and a property are one member. */
export declare class Accessor {
  get size(): number;
  set size(value: number);
  get fixed(): string;
}
export interface Accessor {
  size: number;
  fixed: string;
  label: string;
}

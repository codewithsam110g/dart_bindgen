// The declaring library of every barrel below.
/** Literal-keyed overloads (RC2-002). */
export declare function on(event: "click", value: number): string;
export declare function on(event: "hover", value: number): string;
export declare function on(event: number): string;
/** An exported name with a leading underscore, with and without overloads (VFY-003, HD-30). */
export declare function _pick(kind: "one"): string;
export declare function _pick(kind: "two"): string;
export declare function _sum(a: number): number;
export declare function _sum(a: number, b: number): number;
export declare function _helper(): string;
/** A Dart keyword. */
declare function returned(): string;
export { returned as in };
/** The first position never tells the overloads apart, the second does (RC2-018). */
export declare function emit(kind: "ev", name: "start"): string;
export declare function emit(kind: "ev", name: "stop"): string;
/** A class with names bound beside it: an extension member and a static an inherited member hides. */
export declare class Base {
  id(): string;
}
export declare class Meter extends Base {
  constructor(size: number);
  "max-size": number;
  static id(): string;
}
/** A returned function type: its name follows the parameters of the type. */
export declare function makeFunction(): (a: number) => string;
/** One name, a type and a value (RC2-003). */
export interface Dual {
  kind: string;
}
export declare const Dual: Dual;

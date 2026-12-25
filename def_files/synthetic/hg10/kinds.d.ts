// RC2-012 (D-48 rule 1): a renamed member hides nothing from the classes below it, a rename never lands on a name
// that exists, and an overload that is already numbered is not renamed when it does not clash.
export declare class Flip {
  foo(): string;
}
export declare class FlipSub extends Flip {
  foo: number;
}
export declare class FlipSub2 extends FlipSub {
  foo: number;
}
export declare class FlipSub3 extends FlipSub2 {
  foo(): string;
}
export declare class BaseShadow {
  bar: number;
}
export declare class SubShadow extends BaseShadow {
  bar(): string;
  JS$bar: string;
}
export declare class LeafShadow extends SubShadow {
  bar(): string;
}
export declare class BaseOverload {
  over: number;
}
export declare class SubOverload extends BaseOverload {
  over(a: number): string;
  over(a: string): string;
}
// An overload's number can be a name a superclass has.
export declare class BaseNumbered {
  x_1: number;
}
export declare class SubNumbered extends BaseNumbered {
  x(a: number): string;
  x(a: string): string;
}
export declare class Reserved {
  dynamic: number;
  JS$dynamic: string;
}

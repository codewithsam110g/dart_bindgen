/** A literal name equal to the type's own (RC2-005), and the same through an alias that names the type. */
export declare class Foo_bar {
  Foo(k: "bar"): string;
  Foo(k: "baz"): string;
}
export type Opt_on = {
  Opt(k: "on"): void;
  Opt(k: "off"): void;
};
/** A member named like the only name its class is exported under. */
declare class Hidden {
  Shown(): string;
}
export { Hidden as Shown };
/** One Dart name from two JavaScript keys (RC2-006): a literal name, a number, a rewritten key, an accessor pair. */
export interface LeftKeys {
  on(e: "click"): string;
  on(e: "hover"): string;
  foo(x: number): string;
  foo(x: string): string;
  readonly "a-b": string;
}
export interface RightKeys {
  on_click(): string;
  foo_1(): string;
  JS$a_b: string;
}
export interface BothKeys extends LeftKeys, RightKeys {}
export interface BelowKeys extends BothKeys {}
export declare const both: BelowKeys;

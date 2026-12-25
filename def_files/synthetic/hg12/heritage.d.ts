export declare class Base {
  constructor();
  foo(): string;
}
export declare class Mid extends Base {
  // @ts-expect-error a method in the class above
  foo: number;
}
export interface I {
  foo(): string;
}
// @ts-expect-error foo is a number to TypeScript
export declare class Sub extends Mid implements I {
  constructor();
}
export declare class Pair extends Base {
  // @ts-expect-error a method in the class above
  get foo(): number;
  set foo(value: number);
}

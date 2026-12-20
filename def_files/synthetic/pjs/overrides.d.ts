// D-48 rule 4: an override accepts every positional parameter of every overridden declaration's emitted form (a rest
// parameter counts as its expanded optional positions) and requires no more than the fewest any of them requires.
export declare class Base {
  run(...args: any[]): void;
}
export declare class Mid extends Base {
  run(first: number, ...args: any[]): void;
}
export declare class Leaf extends Mid {
  run(first: number): void;
}
export declare class Collector {
  emplace(...values: number[]): void;
}
export declare class Pair extends Collector {
  emplace(a: number, b: number): void;
}

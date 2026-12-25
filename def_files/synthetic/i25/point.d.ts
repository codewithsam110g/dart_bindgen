export declare class Point {
  constructor(x: number, y: number);
  x: number;
  y: number;
  clone(): Point;
  static origin: Point;
}
export declare function Point(x: number, y: number): Point;
export declare namespace Point { const unit: Point; }
export declare class Size { constructor(value: number); value: number }
export declare function Size(value: number): Size;
export declare function Size(text: string): Size;

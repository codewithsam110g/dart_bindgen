import { Point } from "./point";
// Identical to the exported ones: they are not written.
type Point2D = { x: number; y: number };
interface Corner { label?: string; at: Point2D }
/** What `paint` takes. */
interface Options { color: string }
declare class Shape { constructor(name: string); name: string; static count: number }
declare enum Mode { Slow = "slow" }
declare const limit: string;
export declare class Image { static copy(from: Point2D, to: Point): string; corner(at: Corner): string }
export declare class Marked implements Corner { constructor(x: number); at: Point2D; label?: string }
export declare function paint(options: Options): string;
export declare function draw(shape: Shape): string;
export declare function speed(mode: Mode): string;
export declare function text(value: string | number): string;
export declare namespace Inner { interface Shape { inner: number } function use(shape: Shape): number }
export * from "./shapes";
export * from "./point";

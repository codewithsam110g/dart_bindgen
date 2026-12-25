export interface Point2D { x: number; y: number }
export interface Corner { at: Point2D; label?: string }
export interface Options { size: number }
export declare class Shape { constructor(size: number); size: number }
export declare enum Mode { Fast = 1 }
export declare const limit: number;
export interface StringOrNum { helper: number }

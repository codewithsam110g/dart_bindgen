// Declares names of a.d.ts differently, so two `export *` disagree on them.
export declare function on(event: "click", value: number): boolean;
export declare function on(event: "hover", value: number): boolean;
export declare function on(event: "leave"): boolean;
export declare function on(event: boolean): boolean;
export declare function _helper(): number;
export declare function _sum(a: string): string;
export declare function _sum(a: string, b: string): string;
export declare class Meter {
  "max-size": string;
}
export declare const onlyB: string;

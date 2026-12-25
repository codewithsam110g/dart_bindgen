export type MaybeNum = number | undefined;
export declare class OptAlias {
  x?: number | undefined;
  constructor();
}
export interface OptAlias {
  x?: MaybeNum;
  extra: string;
}
export declare class NullText {
  x?: "null" | undefined;
  constructor();
}
export interface NullText {
  x?: "null";
  extra: string;
}

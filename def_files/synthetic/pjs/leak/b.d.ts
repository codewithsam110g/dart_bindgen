import { Box, Parent } from "./a";
export type Link = Box<"x"> | null;
export interface User {
  plain: Box<"x">;
  defaulted: Box;
}
export declare class Child extends Parent {
  draw(geometry: Box): void;
}

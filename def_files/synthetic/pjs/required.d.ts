// D-48 rule 9: members a supertype requires. An overload's `subscribe_1` does not provide `subscribe`; a farther
// writable property's setter is not hidden by a nearer read-only one; a getter below its setter's type gets a
// partner setter; a member a superclass types `dynamic` is restated with the supertype's type; supertypes whose
// members Dart cannot unify are not both kept.
export interface Source {
  subscribe(observer: string): void;
}
export declare class Observable implements Source {
  subscribe(observer?: string): void;
  subscribe(next?: number, error?: number): void;
}
export interface Writable {
  value: number;
}
export interface ReadOnly extends Writable {
  readonly value: number;
}
export declare class Both implements ReadOnly {}
export interface Api {
  bitrate: number;
}
export declare class Fragment implements Api {
  readonly bitrate?: number;
}
export type TextString = string | number;
export declare abstract class Text {
  get text(): string;
  set text(value: TextString);
}
export declare class Html extends Text {
  get text(): string;
  set text(value: TextString);
}
export interface Instruction {
  readonly canBundle: boolean;
}
export declare class View {
  readonly canBundle = true;
}
export declare class Render extends View implements Instruction {}
export interface First {
  m(x: string): First;
}
export interface Second {
  m(x: number): Second;
}
export interface Joined extends First, Second {}

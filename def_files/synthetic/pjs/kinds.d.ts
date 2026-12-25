// D-48 rule 1: one name, one member kind along an inheritance path. A supertype that brings the other kind is left
// out, and the override chain compares a method with methods and a property with properties (I-05).
export interface System {
  init?: (options: string) => void;
  destroy?: () => void;
}
export declare class Accessibility implements System {
  init(options?: string): void;
  destroy(): void;
}
export interface Emitter {
  on(event: string): void;
}
export declare class Clock implements Emitter {
  on: string;
}
export interface Loader {
  getCacheAge?: () => number | null;
}
export declare class BaseLoader implements Loader {
  getCacheAge(): number | null;
}
export declare class FetchLoader extends BaseLoader {
  getCacheAge(): number | null;
}
// The `extends` class cannot be left out: the member that is the other kind becomes `JS$angle`.
export declare class PointBase {
  angle(): number;
}
export declare class Anchor extends PointBase {
  angle: number;
}
// A platform supertype brings its own members: dart:html's EventTarget has a getter `on`.
export declare class Canvas implements EventTarget {
  addEventListener: (type: string) => void;
}
export interface Dispatcher {
  on(event: string): void;
}
export interface Federated extends Dispatcher, EventTarget {}

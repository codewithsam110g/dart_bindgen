// What D-48's changes bind at run time. The JavaScript side is probe.js; main.dart is the Dart side, main.expected
// what it prints.
export declare class Texture {
  dynamic: boolean;
  readonly isTexture: any;
}
export declare function makeTexture(): Texture;

export interface System {
  init?: (options: string) => string;
}
export declare class Accessibility implements System {
  init(options?: string): string;
}
export declare function makeAccessibility(): Accessibility;

export interface Loader {
  getCacheAge?: () => number | null;
}
export declare class BaseLoader implements Loader {
  getCacheAge(): number | null;
}
export declare class FetchLoader extends BaseLoader {
  getCacheAge(): number | null;
}
export declare function makeFetchLoader(): FetchLoader;

export interface Source {
  subscribe(observer: string): string;
}
export declare class Observable implements Source {
  subscribe(observer?: string): string;
  subscribe(next?: number, error?: number): string;
}
export declare function makeObservable(): Observable;

export interface Api {
  bitrate: number;
}
export declare class Fragment implements Api {
  readonly bitrate?: number;
}
export declare function makeFragment(): Fragment;
export declare function bitrateOf(fragment: Fragment): number | undefined;

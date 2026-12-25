// EXP-1 (I-16): the hls.js shape — a class declared locally and exported as
// the default. Generated with `--js-root Root --root-is-default`: the class
// binds `Root` itself, the script build's global is the class.
declare class Widget {
  static run(): void;
}
export default Widget;
export declare const version: string;

// D-48 rule 9: two supertypes that both bring a call signature, as a `call` method Dart cannot unify, are not both
// kept (HERITAGE_MEMBER_CONFLICT). `dart:js_interop` output restates `call` from the nearest supertype instead
// (D-50, I-08).
export interface Callable {
  (x: string): Callable;
  label: string;
}
export interface OtherCallable {
  (x: number): OtherCallable;
  label: string;
}
export interface BothCallable extends Callable, OtherCallable {}

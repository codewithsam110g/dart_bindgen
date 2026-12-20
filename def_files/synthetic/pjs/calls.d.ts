// D-48 rule 9: two supertypes that both bring a call signature, as a `call` method Dart cannot unify, are not both
// kept (HERITAGE_MEMBER_CONFLICT). Only `package:js` output has the rule: `dart:js_interop` output of this input
// is rejected by the compiler for its own reason, which this brief does not change.
export interface Callable {
  (x: string): Callable;
  label: string;
}
export interface OtherCallable {
  (x: number): OtherCallable;
  label: string;
}
export interface BothCallable extends Callable, OtherCallable {}

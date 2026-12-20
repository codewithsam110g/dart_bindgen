// EXP-4 / EXP-5: a function merged with a namespace, declared globally.
declare function MergedThing(): void;
declare namespace MergedThing {
  function member(): void;
}

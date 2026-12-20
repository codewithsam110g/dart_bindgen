// EXP-1 (I-16): a namespace exported as the default. Under `--js-root Root
// --root-is-default` the namespace's value binds `Root` itself; its members
// keep `Root.<member>` (HD-17's `export =` shape reached by a default).
declare namespace Tools {
  const level: string;
  function run(): void;
}
export default Tools;

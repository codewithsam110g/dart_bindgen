// EXP-1 (I-16): a default export of a function and of a named const, under
// `--js-root Root --root-is-default`: the default binds `Root` itself; the
// named export keeps `Root.<name>`.
export default function helper(): void;
export declare const limit: number;

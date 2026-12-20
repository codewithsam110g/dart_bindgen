// EXP-1 (I-16): the konva shape — a const declared elsewhere and exported as
// the default of the entry. Under `--js-root Root --root-is-default` the const
// binds `Root` itself, and the entry library (whose only export is the default)
// is written and re-exports it (EXP-3, I-18).
import { Shared } from "./shared-default";
export default Shared;

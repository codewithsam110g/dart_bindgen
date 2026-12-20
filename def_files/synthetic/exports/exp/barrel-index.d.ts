// EXP-3 (I-18): a barrel whose only export is `export default X` of an
// imported name. konva's `lib/index.d.ts` gave 16 files and no `index.dart`;
// the barrel rule never counted assignment records. The entry library is
// written and re-exports the declaration under its own name (HD-18).
import { BarrelKonva } from "./barrel-full";
export default BarrelKonva;

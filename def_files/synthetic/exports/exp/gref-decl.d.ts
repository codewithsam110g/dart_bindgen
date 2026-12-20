// EXP-4 (I-19, @types/jquery's shape): a global declaration the entry reaches
// through `/// <reference path>`; the entry's `export =` names it.
declare const GlobalThing: { x: number };

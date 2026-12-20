// Script file: the class half of the global `GlobalBox`. The global merge
// (HD-06) moves it into the first declaring file's group, where the
// class/interface merge (I-20) folds it into one class with defaulted type
// parameters. This file emits nothing of its own.
declare class GlobalBox<T = unknown> { value: T }

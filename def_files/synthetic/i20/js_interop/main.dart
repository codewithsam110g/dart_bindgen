// The I-20 probe against the dart:js_interop output (D-06): the same calls as
// ../main.dart, written against extension types — merged members are inherited
// through `implements`, and Dart values cross with `toJS` and `toDart`. A
// member of a raw supertype reads as `JSAny?`: JavaScript's value prints as
// itself. Expected output: ../main.expected, unchanged.
import 'dart:js_interop';

import 'package:dc/js_interop/i20/merge.dart';
import 'package:dc/js_interop/i20/globals_a.dart';

void main() {
  // One Box type carries the members of both declarations.
  final box = Box<JSNumber>();
  box.value = 1.toJS;
  print(box.value.toDartInt);
  print(box.tag);

  // The subclass sees the merged members through the extension type it implements.
  final crate = Crate();
  crate.value = 2.toJS;
  print(crate.value);
  print(crate.tag);
  print(crate.size);

  // The pixi shape: the interface's parameter has no default the class's has.
  final layer = Layer<JSAny?>();
  layer.depth = 3.toJS;
  print(layer.depth);
  print(layer.label);

  // Heritage from both declarations: both supertypes' members are there.
  final holds = Holds();
  print(holds.origin);
  print(holds.tag2);
  print(holds.held);
  print(holds.note);

  // The merged interface + class + namespace is one type; the namespace's
  // member is a top-level binding under the type's path.
  final counted = Counted();
  counted.count = 4;
  counted.total = 5;
  print(counted.count);
  print(counted.total);
  print(step);

  // The global merge owns the symbol to the first file: one type, both halves.
  final global = GlobalBox<JSNumber>();
  global.value = 6.toJS;
  print(global.value.toDartInt);
  print(global.tag);
}

// Dart side of the I-20 probe, package:js output. Expected output: main.expected.
import 'package:dc/i20/merge.dart';
import 'package:dc/i20/globals_a.dart';

void main() {
  // One Box type carries the members of both declarations.
  final box = Box<num>();
  box.value = 1;
  print(box.value);
  print(box.tag);

  // The subclass sees the merged members through Dart inheritance.
  final crate = Crate();
  crate.value = 2;
  print(crate.value);
  print(crate.tag);
  print(crate.size);

  // The pixi shape: the interface's parameter has no default the class's has.
  final layer = Layer();
  layer.depth = 3;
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
  final global = GlobalBox<num>();
  global.value = 6;
  print(global.value);
  print(global.tag);
}

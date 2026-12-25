// Dart side of the I-25 probe, dart:js_interop output. Expected output: ../main.expected.
import 'dart:js_interop';

import 'package:dc/js_interop/i25/index.dart';

void main() {
  // The exported type, built here and taken where the private one was written.
  final Point2D from = Point2D(x: 1, y: 2);
  print(Image.copy(from, Point(3, 4)));
  print(Image().corner(Corner(at: from, label: 'red')));
  final Corner marked = Marked(8);
  print(marked.at.x);
  // The class, the function beside it, and what else has the name.
  final Point point = JS$Point(1, 2).clone();
  print(point.x);
  print(Point.origin.x);
  print(unit.y);
  print(Size(5).value);
  print(JS$Size_1(5).value);
  print(JS$Size_2('four').value);
  // A value of a private type, for the call that takes one.
  print(paint(Options$private(color: 'blue')));
  print(draw(Shape$private('round')));
  print(Shape$private.count);
  print(speed(Mode$private.Slow));
  print(use(Inner_Shape(inner: 21)));
  // The exported ones of the same names.
  print(Options(size: 9).size);
  print(Shape(6).size);
  print(Mode.Fast);
  print(limit);
  print(StringOrNum(helper: 3).helper);
  print(text('a'.toJS));
}

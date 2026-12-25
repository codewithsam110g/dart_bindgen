// Dart side of the HG-12 probe, dart:js_interop output. Expected output: ../main.expected.
import 'package:dc/js_interop/hg12/alias.dart' as alias;
import 'package:dc/js_interop/hg12/heritage.dart';
import 'package:dc/js_interop/hg12/merge.dart';
import 'package:dc/js_interop/hg12/ns-default.dart' as ns_default;
import 'package:dc/js_interop/hg12/ns-equals.dart' as ns_equals;
import 'package:dc/js_interop/hg12/object-names.dart';
import 'package:dc/js_interop/hg12/over-star.dart' as over_star;
import 'package:dc/js_interop/hg12/two-stars.dart' as two_stars;
import 'package:dc/js_interop/hg12/unrenamed.dart' as unrenamed;

void main() {
  // A made-up name gives way to what the star exports.
  print(over_star.listen_click());
  print(over_star.listen_1('click'));
  print(over_star.listen_hover('hover'));
  print(over_star.g_1());
  print(over_star.g_1_2(1));
  print(over_star.g_2('two'));
  // The listed name is the list's.
  print(over_star.on_click('click'));
  // Two stars: the overload's own library gave way.
  print(two_stars.h_1());
  print(two_stars.h_1_2(1));
  print(two_stars.h_2('two'));
  // A list keeps the names the library wrote.
  final String constant = unrenamed.fn_1;
  print(constant);
  print(unrenamed.fn_1_2(1));
  print(unrenamed.fn_2('two'));
  // Aliases in the declaring file.
  print(alias.pick_one());
  print(alias.pick_1('one'));
  print(alias.sum_2());
  print(alias.sum_2_2('two'));
  // A namespace with no declaration of its own.
  print(ns_default.foo());
  print(ns_default.bar_2('two'));
  print(ns_equals.deep());
  // A restated `toString`, and a static below an inherited one.
  print(both.JS$toString());
  print(below.JS$toString());
  print(below.size);
  print(Kind().JS$toString());
  print(Kind_JS$toString());
  // One type with both halves' members.
  final opt = OptAlias();
  opt.x = 3;
  print(opt.x);
  print(opt.extra);
  print(NullText().x);
  print(NullText().extra);
  // The interface's member is the one the class body has.
  final I fits = Sub();
  print(fits.foo());
}

// Dart side of the HG-9 probe, package:js output. Expected output: main.expected.
// Every name below is read through a barrel, never from the declaring library.
import 'package:dc/hg9/default-dual.dart' as default_dual;
import 'package:dc/hg9/default-overloads.dart' as default_overloads;
import 'package:dc/hg9/explicit.dart' as explicit;
import 'package:dc/hg9/explicit-one-star.dart' as one_star;
import 'package:dc/hg9/named.dart' as named;
import 'package:dc/hg9/renamed.dart' as renamed;
import 'package:dc/hg9/merge.dart';
import 'package:dc/hg9/types.dart';

void main() {
  // RC2-002, RC2-018, VFY-003: `export { … } from` shows the names the declaring library writes.
  print(named.on_1('click', 1));
  print(named.on_2('hover', 2));
  print(named.on_3(3));
  print(named.JS$_pick_1('one'));
  print(named.JS$_pick_2('two'));
  print(named.JS$_sum_1(1));
  print(named.JS$_sum_2(1, 2));
  print(named.JS$_helper());
  print(named.JS$in());
  print(named.emit_1('ev', 'start'));
  print(named.emit_2('ev', 'stop'));
  // What a class brings beside itself.
  print(named.Meter(4).JS$max_size);
  print(named.Meter(4).id());
  print(named.Meter_id());
  print(named.JS$Dual.kind);
  // A renamed re-export.
  print(renamed.listen_1('click', 5));
  print(renamed.watch_1('click', 6));
  print(renamed.watch_2('hover', 7));
  print(renamed.watch_hover());
  print(renamed.total_2(2, 3));
  print(renamed.Gauge(8).JS$max_size);
  print(renamed.Meter_id());
  // RC2-003: a default export of overloads, and of a type beside a value.
  print(default_overloads.on_2('hover', 9));
  print(default_overloads.on_3(10));
  final default_dual.Dual dual = default_dual.JS$Dual;
  print(dual.kind);
  // RC2-004: an explicit re-export over two stars, and over one.
  print(explicit.JS$_helper());
  print(explicit.JS$_sum_2(3, 4));
  print(explicit.on_1('click', 11));
  print(explicit.Meter(12).JS$max_size);
  print(one_star.JS$_helper());
  print(one_star.JS$_sum_2(3, 4));
  print(one_star.on_1('click', 11));
  print(one_star.Meter(12).JS$max_size);
  // RC2-005: a literal name that would be the type's own.
  print(Foo_bar().Foo_1('bar'));
  print(Foo_bar().Foo_2('baz'));
  print(Shown().JS$Shown());
  // RC2-006: the nearest supertype's member under each shared Dart name.
  // (package:js binds the left supertype's through its extension.)
  print(LeftKeysExtension(both).on_1('click'));
  print(LeftKeysExtension(both).foo_1(1));
  print(LeftKeysExtension(both).JS$a_b);
  // RC2-007: one type, with both halves' members.
  print(StaticAndInstance.tag);
  print(StaticAndInstance.count);
  final object = StaticAndInstance();
  print(object.tag_2);
  print(object.count_2);
  print(object.extra);
  final spelled = Spelled<String>();
  print(spelled.x);
  print(spelled.describe());
  print(spelled.text);
  print(spelled.merged);
  final accessor = Accessor();
  accessor.size = 13;
  print(accessor.size);
  print(accessor.fixed);
  print(accessor.label);
}

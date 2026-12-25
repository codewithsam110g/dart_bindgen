// What HG-10's output binds at run time: each call must reach the JavaScript member its name stands for.
import 'package:dc/hg10/kinds.dart';
import 'package:dc/hg10/overrides.dart';

void main() {
  // Three levels, the kinds alternating: the method from every level, the property through each extension.
  final sub3 = FlipSub3();
  print(sub3.foo());
  print(FlipSub2().JS$foo);
  print(FlipSub().JS$foo);
  print(Flip().foo());
  // `JS$bar` is a member of its own; `bar` keeps a name that reaches it.
  final shadow = SubShadow();
  print(shadow.JS$bar);
  print(shadow.JS$bar_2());
  print(LeafShadow().JS$bar_2());
  final BaseShadow base = BaseShadow();
  print(base.bar);
  // Numbered overloads below a property, and one whose number a superclass has as a name.
  print(SubOverload().over_1(1));
  print(SubOverload().over_2('a'));
  print(SubNumbered().x_1);
  print(SubNumbered().JS$x_1(1));
  print(SubNumbered().x_2('a'));
  print(Reserved().JS$dynamic);
  print(Reserved().JS$dynamic_2);
  // Overrides at the third level, called through the class and through the top of the chain.
  final leaf = Leaf2();
  print(leaf.g<Dog>(Dog(a: 1, b: 2)).b);
  final Base2 top = leaf;
  print(top.h<Animal>(Animal(a: 3)).a);
  print(Under().f<Dog>(Dog(a: 1, b: 5)).b);
  print(CountLeaf().id<String>('kept'));
  print(ChainLeaf().f<Box>(Box(a: 7)).a);
}

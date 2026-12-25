// Dart side of the D-48 runtime probe. Expected output: main.expected.
import 'package:dc/pjs_runtime/probe.dart';

void main() {
  // An instance member named `dynamic` is JS$dynamic, bound to the key `dynamic`.
  final texture = makeTexture();
  print(texture.JS$dynamic);
  texture.JS$dynamic = false;
  print(texture.JS$dynamic);

  // A method that implements a function-typed property stays a method: `this` reaches it, and its return type is its own.
  final String result = makeAccessibility().init("x");
  print(result);

  // The method keeps its own return type under a subclass (I-05): a number, not the property's function type.
  final num? age = makeFetchLoader().getCacheAge();
  print(age);

  // The class restates `subscribe`, which its numbered overloads do not provide, and a call through the interface binds it.
  final Source source = makeObservable();
  source.subscribe("observer");
  print(source.subscribe("a"));

  // A getter below its setter's type gets a partner setter that writes the key.
  final fragment = makeFragment();
  fragment.bitrate = 5;
  print(bitrateOf(fragment));
}

// Dart side of the RC2-001 probe, dart:js_interop output. Expected output: main.expected.
import 'package:dc/js_interop/hg9_root/lib.dart';

void main() {
  print(MyLib.ping());
  print(MyLib('named').name);
}

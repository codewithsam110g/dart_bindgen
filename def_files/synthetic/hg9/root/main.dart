// Dart side of the RC2-001 probe, package:js output. Expected output: main.expected.
import 'package:dc/hg9_root/lib.dart';

void main() {
  print(MyLib.ping());
  print(MyLib('named').name);
}

# The `ovl` fixture set: overloads named by their distinguishing literal

RS-32, the OVL brief. In `dart:js_interop` output, an overload group whose
first distinguishing parameter position holds a single string literal in two
or more overloads names each literal-keyed overload `<name>_<key>` (the
literal as a lowerCamelCase Dart identifier); every other overload keeps
today's numbered name. `package:js` output is untouched (D-44, D-48 rule 11).

`overloads.d.ts` carries every shape the policy keys, converts, or falls back
on — event-style groups, converted keys (`"mouse-down"`, `"pointer:up"`),
intra-group and own-member and inherited collisions, a literal at the second
parameter (matter-js's `Events.on` shape, static), a subclass redeclaring the
group, a top-level function group, a union that must not key, a literal behind
a type alias, invalid keys, constructors (not keyed), a D-50 restatement of
keyed names from two supertypes, and call signatures (not keyed). The names
each shape must carry are pinned by the RS-32 block of
`test/jsinterop-backend.test.ts`; the Dart gate runs this set in both targets.

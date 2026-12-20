// Uses every promise the EXP fixtures make, the way an application would:
// the default export under the root (I-16), the explicit re-export the entry
// library must not hide (I-17), the barrel whose only export is a default
// (I-18) and `export =` of a global declaration (I-19). Analyzed with the
// generated libraries by `pnpm test:dart`.
import '../exp_defaults/class-default.dart' as cd;
import '../exp_defaults/function-default.dart' as fd;
import '../exp_defaults/import-default.dart' as id;
import '../exp_defaults/ns-default.dart' as nd;
import '../exp_defaults/renamed-default.dart' as rd;
import '../exp_stars/stars-entry.dart' as se;
import '../exp_stars/star-types-entry.dart' as st;
import '../exp_barrel/barrel-index.dart' as bi;
import '../exp_barrel/gref-index.dart' as gi;
import '../exp_barrel/gref-merged-index.dart' as gm;
import '../exp_barrel/gref-merged.dart' as gme;
import '../exp_alias/alias-entry.dart' as ae;
import '../exp_alias/alias-core.dart' as ac;

String useEveryExpPromise() {
  // EXP-1: under `--js-root Root --root-is-default` the defaults bind Root
  // itself; the renamed default is a typedef over the class, and a namespace
  // default's members sit directly on the root.
  cd.Widget.run();
  fd.helper();
  nd.run();
  final cd.Widget widget = cd.Widget();
  final rd.Renamed renamed = rd.Renamed();
  // EXP-2a: the entry exports the name its explicit re-export names, and not
  // the star's other declaration of it.
  final num thing = se.Thing;
  final st.StarThing typed = st.StarThing(b: 1);
  // EXP-2b: the dependency's alias binds the name its export list gives.
  final num aliased = ac.Interaction.z();
  // EXP-3: the barrel whose only export is a default re-exports it.
  final String konva = bi.BarrelKonva.version;
  // EXP-4: `export =` of a global declaration resolves; the merged function's
  // namespace member keeps its own path.
  gm.MergedThing();
  gme.member();
  return <String>[
    cd.version,
    fd.limit.toString(),
    id.Shared.value,
    nd.level,
    widget.runtimeType.toString(),
    renamed.runtimeType.toString(),
    thing.toString(),
    typed.b.toString(),
    ae.Interaction.z().toString(),
    aliased.toString(),
    konva,
    gi.GlobalThing.x.toString(),
  ].join(",");
}

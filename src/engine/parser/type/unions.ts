import * as ts from "ts-morph";
import { IRType, TypeKind } from "@ir/type";
import { parseType } from "./type";
import { ParseContext } from "@parser/context";
import { combineNullish, isNullOrUndefined, nullishOf } from "./keywords";

export function handleUnionType(
  node: ts.UnionTypeNode,
  depth: number,
  context: ParseContext,
): IRType {
  const unionNodes = node.getTypeNodes();

  const isNullable = unionNodes.some(isNullOrUndefined);
  const added = nullishOf(unionNodes);
  const marked = (nullish: IRType["nullish"]): Pick<IRType, "nullish"> => (nullish ? { nullish } : {});
  const unionIRs = unionNodes.flatMap((unionNode, index) =>
    isNullOrUndefined(unionNode)
      ? []
      : [
          parseType(
            unionNode,
            depth + 1,
            context.child(`union_${index}`),
          ),
        ],
  );

  // `null | undefined` filters down to nothing. The old shape returned a Union
  // with an empty `unionTypes`, and `emitType` reached straight for `[0]` — so
  // this threw, and the emitter phase's try/catch turned a whole declaration
  // into `// ERROR emitting ...` (`T-15`).
  if (unionIRs.length === 0) {
    return { kind: TypeKind.Any, name: TypeKind.Any, isNullable: true, ...marked(added) };
  }

  // A union of one member *is* that member. Keeping the wrapper meant the IR
  // carried a node that means nothing, and every backend had to reimplement the
  // same unwrapping — `emitType` already did (`T-12`). Normalised here so the
  // IR states the truth and the emitter stops compensating.
  if (unionIRs.length === 1) {
    return {
      ...unionIRs[0],
      isNullable: unionIRs[0].isNullable || isNullable,
      ...marked(combineNullish(unionIRs[0].nullish, added)),
    };
  }

  return {
    kind: TypeKind.Union,
    name: TypeKind.Union,
    isNullable,
    ...marked(added),
    unionTypes: unionIRs,
  };
}

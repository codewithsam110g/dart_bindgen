// D-48 rule 7: an import prefix avoids Dart's built-in identifiers and a member or parameter named like it where it
// is used; a prefix that does neither keeps its name.
import { Node as OtherNode } from "./node";
import { Thing as OtherThing } from "./static";

// A member and a parameter named `node`, beside the prefix `node`.
export declare class Node {
  constructor(node: OtherNode);
  node: OtherNode;
}

// A prefix that would be the built-in identifier `static`.
export declare class Thing {
  constructor();
  other: OtherThing;
}

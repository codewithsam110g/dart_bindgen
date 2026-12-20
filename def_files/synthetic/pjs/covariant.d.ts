// D-48 rule 3: a member emitted into the class's extension (here a leading-underscore name, `JS$_hidden`) overrides
// nothing, so it takes no `covariant`.
export declare class Base {
  _hidden(index: number): void;
  _field: number;
}
export declare class Sub extends Base {
  _hidden(index: number): void;
  _field: number;
}

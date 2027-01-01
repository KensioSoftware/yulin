/**
 * The operators a metric math expression combines two values with.
 */
export type SimCloudWatchMathOperator =
  | "||"
  | "&&"
  | "=="
  | "!="
  | "<="
  | ">="
  | "<"
  | ">"
  | "+"
  | "-"
  | "*"
  | "/"
  | "^";

/**
 * A call to a metric math function.
 */
export interface SimCloudWatchMathCall {
  readonly kind: "call";
  readonly name: string;
  readonly parameters: readonly SimCloudWatchMathNode[];
}

/**
 * One part of a parsed metric math expression.
 */
export type SimCloudWatchMathNode =
  | SimCloudWatchMathCall
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "text"; readonly value: string }
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "list"; readonly items: readonly SimCloudWatchMathNode[] }
  | { readonly kind: "negation"; readonly of: SimCloudWatchMathNode }
  | {
      readonly kind: "operation";
      readonly operator: SimCloudWatchMathOperator;
      readonly left: SimCloudWatchMathNode;
      readonly right: SimCloudWatchMathNode;
    };

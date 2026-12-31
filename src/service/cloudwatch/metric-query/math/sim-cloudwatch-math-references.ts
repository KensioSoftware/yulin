import type { SimCloudWatchMathNode } from "./sim-cloudwatch-math-node.js";

/**
 * The query Ids an expression names, and whether it reads every metric in the
 * request through METRICS.
 */
export interface SimCloudWatchMathReferences {
  readonly names: readonly string[];
  readonly readsEveryMetric: boolean;
}

/**
 * What an expression depends on.
 */
export function simCloudWatchMathReferences(
  node: SimCloudWatchMathNode,
): SimCloudWatchMathReferences {
  const nodes = withDescendants(node);

  return {
    names: nodes.flatMap((one) => (one.kind === "name" ? [one.name] : [])),
    readsEveryMetric: nodes.some(
      (one) => one.kind === "call" && one.name === "METRICS",
    ),
  };
}

function withDescendants(
  node: SimCloudWatchMathNode,
): readonly SimCloudWatchMathNode[] {
  return [node, ...childrenOf(node).flatMap((child) => withDescendants(child))];
}

function childrenOf(
  node: SimCloudWatchMathNode,
): readonly SimCloudWatchMathNode[] {
  switch (node.kind) {
    case "number":
    case "text":
    case "name": {
      return [];
    }
    case "list": {
      return node.items;
    }
    case "negation": {
      return [node.of];
    }
    case "operation": {
      return [node.left, node.right];
    }
    case "call": {
      return node.parameters;
    }
  }
}

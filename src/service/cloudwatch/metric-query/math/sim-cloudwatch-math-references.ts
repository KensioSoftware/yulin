import type { SimCloudWatchMathNode } from "./sim-cloudwatch-math-node.js";

/**
 * The query Ids an expression names, and the text each METRICS call looks for
 * in the Ids of the metrics it reads. METRICS() looks for nothing and reads
 * every metric.
 */
export interface SimCloudWatchMathReferences {
  readonly names: readonly string[];
  readonly metricFilters: readonly string[];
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
    metricFilters: nodes.flatMap((one) =>
      one.kind === "call" && one.name === "METRICS"
        ? filterOf(one.parameters.at(0))
        : [],
    ),
  };
}

function filterOf(parameter: SimCloudWatchMathNode | undefined): string {
  return parameter?.kind === "text" ? parameter.value : "";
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

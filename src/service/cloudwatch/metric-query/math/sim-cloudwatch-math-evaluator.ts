import type { SimCloudWatchSeries } from "../sim-cloudwatch-series.js";
import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";
import {
  type SimCloudWatchMathFiller,
  simCloudWatchMathFill,
} from "./sim-cloudwatch-math-fill.js";
import { simCloudWatchMathFunction } from "./sim-cloudwatch-math-functions.js";
import type {
  SimCloudWatchMathCall,
  SimCloudWatchMathNode,
} from "./sim-cloudwatch-math-node.js";
import { simCloudWatchMathOperation } from "./sim-cloudwatch-math-operation.js";
import {
  arrayOf,
  type SimCloudWatchMathScope,
  type SimCloudWatchMathValue,
  scalarOf,
} from "./sim-cloudwatch-math-value.js";

/**
 * Work out what an expression comes to.
 */
export function evaluateSimCloudWatchMath(
  node: SimCloudWatchMathNode,
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  switch (node.kind) {
    case "number": {
      return scalarOf(node.value);
    }
    case "text": {
      throw simCloudWatchMathError(`"${node.value}" is text, not a value.`);
    }
    case "name": {
      return scope.named(node.name);
    }
    case "list": {
      return arrayOf(node.items.flatMap((item) => seriesIn(item, scope)));
    }
    case "negation": {
      return simCloudWatchMathOperation(
        "*",
        scalarOf(-1),
        evaluateSimCloudWatchMath(node.of, scope),
      );
    }
    case "operation": {
      return simCloudWatchMathOperation(
        node.operator,
        evaluateSimCloudWatchMath(node.left, scope),
        evaluateSimCloudWatchMath(node.right, scope),
      );
    }
    case "call": {
      return called(node, scope);
    }
  }
}

function seriesIn(
  item: SimCloudWatchMathNode,
  scope: SimCloudWatchMathScope,
): readonly SimCloudWatchSeries[] {
  const value = evaluateSimCloudWatchMath(item, scope);

  if (value.kind === "scalar") {
    throw simCloudWatchMathError("An array holds time series, not numbers.");
  }

  return value.kind === "series" ? [value.series] : value.array;
}

/**
 * A function call. METRICS, PERIOD and FILL read the expression itself. The
 * rest read the values their parameters come to.
 */
function called(
  call: SimCloudWatchMathCall,
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  switch (call.name) {
    case "METRICS": {
      return metrics(call, scope);
    }
    case "PERIOD": {
      return period(call, scope);
    }
    case "FILL": {
      return filled(call, scope);
    }
    default: {
      return simCloudWatchMathFunction(
        call.name,
        call.parameters.map((one) => evaluateSimCloudWatchMath(one, scope)),
        scope,
      );
    }
  }
}

function metrics(
  { parameters }: SimCloudWatchMathCall,
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  const [filter] = parameters;

  if (filter !== undefined && filter.kind !== "text") {
    throw simCloudWatchMathError("METRICS takes text to find in a metric Id.");
  }

  return arrayOf(
    scope
      .metrics()
      .filter(({ id }) => id.includes(filter?.value ?? ""))
      .map(({ series }) => series),
  );
}

function period(
  { parameters }: SimCloudWatchMathCall,
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  const [of] = parameters;
  const metric = scope
    .metrics()
    .find(({ id }) => of?.kind === "name" && of.name === id);

  if (metric === undefined) {
    throw simCloudWatchMathError("PERIOD takes the Id of a metric.");
  }

  return scalarOf(metric.period);
}

function filled(
  { parameters }: SimCloudWatchMathCall,
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathValue {
  const [of, filler] = parameters;

  if (of === undefined || filler === undefined) {
    throw simCloudWatchMathError(
      "FILL takes a time series and what to fill it with.",
    );
  }

  return simCloudWatchMathFill(
    evaluateSimCloudWatchMath(of, scope),
    fillerOf(filler, scope),
    scope,
  );
}

function fillerOf(
  node: SimCloudWatchMathNode,
  scope: SimCloudWatchMathScope,
): SimCloudWatchMathFiller {
  if (
    node.kind === "name" &&
    (node.name === "REPEAT" || node.name === "LINEAR")
  ) {
    return node.name;
  }

  return evaluateSimCloudWatchMath(node, scope);
}

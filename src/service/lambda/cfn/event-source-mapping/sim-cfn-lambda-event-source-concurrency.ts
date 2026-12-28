import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { SimLambdaError } from "../../error/sim-lambda.error.js";
import { simLambdaEventSourceArnOf } from "../../event-source/sim-lambda-event-source-arn.js";
import {
  simLambdaEventSourceConcurrency,
  type SimLambdaEventSourceConcurrency,
} from "../../event-source/sim-lambda-event-source-concurrency.js";

/**
 * Read the concurrency settings of an AWS::Lambda::EventSourceMapping.
 *
 * A setting the mapping's event source does not take is recorded as ignored,
 * and the mapping is deployed without it.
 */
export function simCfnLambdaEventSourceConcurrency(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
  eventSourceArn: string,
): SimLambdaEventSourceConcurrency {
  return {
    ...settingOf("ParallelizationFactor"),
    ...settingOf("ScalingConfig"),
  };

  function settingOf(
    name: "ParallelizationFactor" | "ScalingConfig",
  ): SimLambdaEventSourceConcurrency {
    const value = new Map(Object.entries(properties)).get(name);

    if (value === undefined) {
      return {};
    }

    try {
      return simLambdaEventSourceConcurrency(
        { [name]: value },
        simLambdaEventSourceArnOf(eventSourceArn).kind,
      );
    } catch (error) {
      if (error instanceof SimLambdaError) {
        resource.ignoreProperty(
          name,
          `The mapping is deployed without ${name}: ${error.message}`,
        );

        return {};
      }

      /* v8 ignore next 2 -- unreachable: reading a setting refuses one it
         cannot use and does nothing else that throws. */
      throw error;
    }
  }
}

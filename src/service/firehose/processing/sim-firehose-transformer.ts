import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type {
  SimFirehoseFailedRecord,
  SimFirehoseRecord,
} from "../delivery/sim-firehose-record.js";
import type { SimFirehoseDeliveryStream } from "../stream/sim-firehose-delivery-stream.js";
import type { SimFirehoseFunctions } from "./sim-firehose-functions.js";
import type { SimFirehoseLambdaTransform } from "./sim-firehose-lambda-transform.js";
import { simFirehoseInvocation } from "./sim-firehose-invocation.js";
import { simFirehoseTransformEvent } from "./sim-firehose-transform-event.js";
import { SimFirehoseTransformResponse } from "./sim-firehose-transform-response.js";
import {
  SimFirehoseTransformationFailure,
  type SimFirehoseTransformationFailures,
} from "./sim-firehose-transformation-failures.js";

interface SimFirehoseTransformerProperties {
  readonly functions: SimFirehoseFunctions;
  readonly failures: SimFirehoseTransformationFailures;
  readonly background: BackgroundScheduler;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The records a transformation has finished with. One the function dropped is
 * in neither list.
 */
export interface SimFirehoseTransformed {
  readonly delivered: readonly SimFirehoseRecord[];
  readonly failed: readonly SimFirehoseFailedRecord[];
}

/**
 * Runs batches of records through a destination's transformation function.
 *
 * An invocation that failed is tried again up to the processor's
 * `NumberOfRetries`, and the attempts follow one another without simulated time
 * passing. A response Firehose cannot read is not tried again.
 */
export class SimFirehoseTransformer {
  readonly #properties: SimFirehoseTransformerProperties;

  constructor(properties: SimFirehoseTransformerProperties) {
    this.#properties = properties;
  }

  /**
   * Transform one batch.
   */
  async transform(
    deliveryStream: SimFirehoseDeliveryStream,
    transform: SimFirehoseLambdaTransform,
    records: readonly SimFirehoseRecord[],
  ): Promise<SimFirehoseTransformed> {
    const attempt = await simFirehoseInvocation(
      this.#properties.functions,
      transform,
      deliveryStream.destination.roleArn,
      simFirehoseTransformEvent(
        deliveryStream,
        this.#properties.accountRegionScope,
        records,
      ),
    );
    const { attempts, payload } = attempt;
    const response = new SimFirehoseTransformResponse(payload);
    const error = attempt.error ?? response.error;
    const endedAt = this.#properties.background.now();
    const delivered: SimFirehoseRecord[] = [];
    const failed: SimFirehoseFailedRecord[] = [];

    if (error !== undefined) {
      this.#properties.failures.record(
        new SimFirehoseTransformationFailure({
          deliveryStreamName: deliveryStream.name,
          functionArn: transform.functionArn,
          recordCount: records.length,
          roleArn: transform.roleArn ?? deliveryStream.destination.roleArn,
          errorCode: error.errorCode,
          error: attempt.cause ?? new Error(error.errorMessage),
        }),
      );
    }

    for (const record of records) {
      const outcome = error ?? response.outcomeOf(record);

      if (outcome === undefined) {
        continue;
      }

      if ("errorCode" in outcome) {
        const { functionArn } = transform;

        failed.push({ ...record, ...outcome, attempts, endedAt, functionArn });
      } else {
        delivered.push(outcome);
      }
    }

    return { delivered, failed };
  }
}

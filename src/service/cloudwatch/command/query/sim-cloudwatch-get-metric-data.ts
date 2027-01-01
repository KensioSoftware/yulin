import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import type { SimCloudWatchMetricStore } from "../../metric/sim-cloudwatch-metric-store.js";
import { requiredSimCloudWatchTimeRange } from "../../metric/sim-cloudwatch-time-range.js";
import { SimCloudWatchQueryEvaluation } from "../../metric-query/sim-cloudwatch-query-evaluation.js";
import type { SimCloudWatchAuthorizer } from "../authorize/sim-cloudwatch-authorizer.js";
import type { SimCloudWatchRequestOptions } from "../sim-cloudwatch-request-options.js";
import type {
  SimGetMetricDataCommand,
  SimGetMetricDataCommandOutput,
} from "./query.command.js";
import { simCloudWatchMetricDataPage } from "./sim-cloudwatch-metric-data-page.js";
import {
  requiredSimCloudWatchQueries,
  simCloudWatchScansAscending,
} from "./sim-cloudwatch-metric-data-request.js";
import { simCloudWatchMetricDataResult } from "./sim-cloudwatch-metric-data-result.js";
import { readSimCloudWatchMetricQueries } from "./sim-cloudwatch-metric-query-input.js";

const getMetricDataAction = "cloudwatch:GetMetricData";

interface SimCloudWatchGetMetricDataProperties {
  readonly metrics: SimCloudWatchMetricStore;
  readonly authorizer: SimCloudWatchAuthorizer;
  readonly accountId: SimAwsAccountId;
}

/**
 * The command that reads several metrics back in one request, and computes
 * metric math over them.
 */
export class SimCloudWatchGetMetricData {
  readonly #metrics: SimCloudWatchMetricStore;
  readonly #authorizer: SimCloudWatchAuthorizer;
  readonly #accountId: SimAwsAccountId;

  constructor(properties: SimCloudWatchGetMetricDataProperties) {
    this.#metrics = properties.metrics;
    this.#authorizer = properties.authorizer;
    this.#accountId = properties.accountId;
  }

  /**
   * Answer each query that asked for its data back.
   */
  handle(
    command: SimGetMetricDataCommand,
    options?: SimCloudWatchRequestOptions,
  ): SimGetMetricDataCommandOutput {
    const input = command.input;

    // Before the input is read, because real IAM decides a request before the
    // service handles it.
    this.#authorizer.authorize(getMetricDataAction, options?.caller);

    const queries = readSimCloudWatchMetricQueries(
      requiredSimCloudWatchQueries(input.MetricDataQueries),
      this.#accountId,
    );
    const ascending = simCloudWatchScansAscending(input.ScanBy);
    const evaluation = new SimCloudWatchQueryEvaluation({
      metrics: this.#metrics,
      queries,
      range: requiredSimCloudWatchTimeRange(input.StartTime, input.EndTime),
    });
    const results = queries
      .filter((query) => query.returnData)
      .flatMap((query) =>
        evaluation
          .series(query)
          .map((series) =>
            simCloudWatchMetricDataResult(query, series, ascending),
          ),
      );
    const page = simCloudWatchMetricDataPage(
      results,
      new Set(
        queries.flatMap(({ id, kind }) => (kind === "expression" ? [id] : [])),
      ),
      input,
    );

    return {
      $metadata: {},
      MetricDataResults: page.results,
      NextToken: page.nextToken,
    };
  }
}

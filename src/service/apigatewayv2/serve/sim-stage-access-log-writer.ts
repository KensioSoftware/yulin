import type { SimClock } from "../../../util/clock/sim-clock.js";
import type { SimAwsAccountId } from "../../aws/sim-aws-account.js";
import type { AwsRegionName } from "../../aws/sim-aws-region.js";
import type { SimAws } from "../../aws/sim-aws.js";
import { simHttpApiAccessLogLine } from "../api/stage/access-log/sim-http-api-access-log-format.js";
import { simHttpApiAccessLogStreamName } from "../api/stage/access-log/sim-http-api-access-log-stream-name.js";
import type { SimHttpApiStage } from "../api/stage/sim-http-api-stage.js";

interface SimStageAccessLogWriterProperties {
  readonly simAws: SimAws;
  readonly clock: SimClock;
}

/**
 * Writes lines to the log group a stage's access log settings name. The write
 * creates a log group that was never declared.
 */
export class SimStageAccessLogWriter {
  readonly #simAws: SimAws;
  readonly #clock: SimClock;

  constructor(properties: SimStageAccessLogWriterProperties) {
    this.#simAws = properties.simAws;
    this.#clock = properties.clock;
  }

  /**
   * Write one line, given the `$context` variables it is made from. A stage
   * with no access log settings writes nothing.
   */
  write(stage: SimHttpApiStage, variables: ReadonlyMap<string, string>): void {
    const settings = stage.accessLogSettings;

    if (settings === undefined) {
      return;
    }

    this.#simAws
      .accountRegionScope(
        settings.accountId as SimAwsAccountId,
        settings.regionName as AwsRegionName,
      )
      .logs()
      .serviceWriter()
      .write(
        settings.logGroupName,
        simHttpApiAccessLogStreamName(this.#clock),
        [simHttpApiAccessLogLine(settings.format, variables)],
      );
  }
}

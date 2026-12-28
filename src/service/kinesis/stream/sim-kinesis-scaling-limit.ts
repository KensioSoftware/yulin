import { SimKinesisLimitExceededException } from "../error/sim-kinesis.error.js";

/**
 * How many times UpdateShardCount scales one stream in a rolling window.
 */
const greatestScalings = 10;

const windowMillis = 24 * 60 * 60 * 1000;

/**
 * How often UpdateShardCount has scaled one stream lately.
 */
export class SimKinesisScalingLimit {
  private scalings: readonly Date[] = [];

  /**
   * Count one more scaling, refusing it if the last 24 hours hold ten already.
   */
  take(at: Date): void {
    const recent = this.scalings.filter(
      (scaling) => at.getTime() - scaling.getTime() < windowMillis,
    );

    if (recent.length >= greatestScalings) {
      throw new SimKinesisLimitExceededException(
        `UpdateShardCount scales a stream at most ${greatestScalings} times ` +
          "in a rolling 24 hours",
      );
    }

    this.scalings = [...recent, at];
  }
}

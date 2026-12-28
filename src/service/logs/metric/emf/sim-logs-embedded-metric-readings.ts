import type { SimLogsStoredEvent } from "../../event/sim-logs-event.js";
import type { SimLogsMetricFilterReading } from "../sim-logs-metric-filter-reading.js";
import { simLogsEmbeddedMetricReading } from "./sim-logs-embedded-metric-datapoints.js";

/**
 * What a batch of log events carried as Embedded Metric Format documents.
 */
export function simLogsEmbeddedMetricReadings(
  events: readonly SimLogsStoredEvent[],
): SimLogsMetricFilterReading {
  const readings = events.map((event) =>
    simLogsEmbeddedMetricReading(event.message, event.ingestionTime),
  );

  return {
    datapoints: readings.flatMap((reading) => reading.datapoints),
    skipped: readings.flatMap((reading) => reading.skipped),
  };
}

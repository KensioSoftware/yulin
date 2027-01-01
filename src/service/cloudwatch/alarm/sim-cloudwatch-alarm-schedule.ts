import type {
  BackgroundScheduler,
  BackgroundTask,
} from "../../../util/background/background.js";
import type { SimCloudWatchMetricStore } from "../metric/sim-cloudwatch-metric-store.js";
import type { SimCloudWatchAlarm } from "./sim-cloudwatch-alarm.js";
import { evaluateSimCloudWatchAlarm } from "./sim-cloudwatch-alarm-evaluation.js";
import {
  simCloudWatchAlarmPeriods,
  simCloudWatchNextEvaluation,
} from "./sim-cloudwatch-alarm-periods.js";
import {
  simCloudWatchAlarmReason,
  simCloudWatchAlarmReasonData,
} from "./sim-cloudwatch-alarm-reason.js";
import type { SimCloudWatchAlarmTransitions } from "./sim-cloudwatch-alarm-transitions.js";
import { hasTooFewSimCloudWatchSamples } from "./sim-cloudwatch-low-samples.js";

interface SimCloudWatchAlarmScheduleProperties {
  readonly metrics: SimCloudWatchMetricStore;
  readonly transitions: SimCloudWatchAlarmTransitions;
  readonly background: BackgroundScheduler;
}

/**
 * Runs each alarm's evaluation on the simulation's clock.
 *
 * Nothing here uses a real timer. An alarm's next evaluation is scheduled on
 * the background scheduler at the next minute, and every evaluation schedules
 * the one after it, so a frozen clock evaluates nothing and
 * `advanceBy({ minutes: 20 })` walks twenty one-minute evaluations and settles
 * before the call returns.
 *
 * Each alarm keeps one task for its whole life, because taking a scheduled
 * turn back off the clock is done by task identity: a fresh closure per
 * evaluation could be scheduled but never cancelled.
 */
export class SimCloudWatchAlarmSchedule {
  readonly #metrics: SimCloudWatchMetricStore;
  readonly #transitions: SimCloudWatchAlarmTransitions;
  readonly #background: BackgroundScheduler;
  readonly #tasks = new Map<string, BackgroundTask>();

  constructor(properties: SimCloudWatchAlarmScheduleProperties) {
    this.#metrics = properties.metrics;
    this.#transitions = properties.transitions;
    this.#background = properties.background;
  }

  /**
   * Start evaluating an alarm, from the next minute.
   *
   * An alarm already being evaluated has its existing turn taken back off the
   * clock first. An alarm looking back over more than a day evaluates hourly,
   * and one redefined to look back over less would otherwise wait out the hour.
   */
  start(alarm: SimCloudWatchAlarm): void {
    this.stop(alarm.name);

    const task = async (): Promise<void> => {
      await this.evaluate(alarm);
    };

    this.#tasks.set(alarm.name, task);
    this.scheduleNext(alarm, task);
  }

  /**
   * Stop evaluating an alarm and take its scheduled turn back off the clock.
   *
   * Without this a deleted alarm would keep waking up, keep reading a metric
   * nothing watches, and keep the simulation from settling.
   */
  stop(alarmName: string): void {
    const task = this.#tasks.get(alarmName);

    if (task === undefined) {
      return;
    }

    this.#tasks.delete(alarmName);
    this.#background.cancelScheduled(task);
  }

  /**
   * Schedule the next turn, then evaluate an alarm against the periods behind
   * it.
   *
   * The clock reads the instant this turn was due at while this runs, so a
   * transition is stamped with when it happened rather than with wherever time
   * was eventually advanced to.
   */
  private async evaluate(alarm: SimCloudWatchAlarm): Promise<void> {
    const task = this.#tasks.get(alarm.name);

    if (task === undefined) {
      return;
    }

    const { definition } = alarm;
    const now = this.#background.now();

    this.scheduleNext(alarm, task);

    if (hasTooFewSimCloudWatchSamples(this.#metrics, definition, now)) {
      return;
    }

    const evaluation = evaluateSimCloudWatchAlarm(
      simCloudWatchAlarmPeriods(this.#metrics, definition, now),
      definition,
    );
    const { state } = evaluation;

    if (state === undefined || state === alarm.state) {
      return;
    }

    await this.#transitions.move(alarm, {
      state,
      reason: simCloudWatchAlarmReason(state, evaluation, definition),
      reasonData: simCloudWatchAlarmReasonData(evaluation, definition, now),
      at: now,
    });
  }

  private scheduleNext(alarm: SimCloudWatchAlarm, task: BackgroundTask): void {
    this.#background.scheduleAt(
      simCloudWatchNextEvaluation(this.#background.now(), alarm.definition),
      task,
    );
  }
}

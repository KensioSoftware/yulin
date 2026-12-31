import type { SimSqsQueueDepth } from "./sim-sqs-queue-depth.js";

const millisecondsPerMinute = 60_000;

/**
 * How long after its last message or request a queue goes on being active.
 */
const activeMilliseconds = 6 * 60 * millisecondsPerMinute;

/**
 * One minute of a queue's history.
 */
export interface SimSqsQueueMinute {
  /** The start of the minute, in milliseconds since the epoch. */
  readonly startedAt: number;

  /** The end of the minute, which is when the depth was taken. */
  readonly sampledAt: number;

  readonly depth: SimSqsQueueDepth;
}

/**
 * Consecutive minutes a queue held the same thing through, counted from the
 * epoch. The end is excluded.
 */
interface SimSqsQueueRun {
  readonly start: number;
  readonly end: number;
  readonly depth: SimSqsQueueDepth;
}

interface SimSqsQueueHistoryProperties {
  readonly createdAt: Date;

  /** What the queue holds at an instant, if no request changes it first. */
  readonly depthAt: (instant: number) => SimSqsQueueDepth;
}

/**
 * What one queue held in each minute it was active.
 *
 * Real SQS samples a queue every minute. Nothing is scheduled to do that here.
 * Between requests a queue's depth follows from its messages alone, so the
 * minutes since the last look are filled in just before the next change, and a
 * stretch the depth stayed the same through is held as one run. A queue left
 * alone for two weeks costs a handful of runs.
 *
 * A queue is active while it holds a message, and for six hours after its last
 * message or request. Real SQS publishes nothing for an inactive one.
 */
export class SimSqsQueueHistory {
  private readonly depthAt: (instant: number) => SimSqsQueueDepth;
  private runs: SimSqsQueueRun[] = [];
  private nextMinute: number;
  private lastActiveAt: number;

  constructor(properties: SimSqsQueueHistoryProperties) {
    this.depthAt = properties.depthAt;
    this.lastActiveAt = properties.createdAt.getTime();
    this.nextMinute = minuteOf(this.lastActiveAt);
  }

  /**
   * Note a request naming the queue, which keeps it active.
   */
  accessed(instant: Date): void {
    this.catchUp(instant);
    this.lastActiveAt = instant.getTime();
  }

  /**
   * Fill in every minute that has ended by an instant.
   *
   * This has to run before anything changes the queue's messages, since it
   * reads the past off the messages there now.
   */
  catchUp(instant: Date): void {
    const end = minuteOf(instant.getTime());

    if (end < this.nextMinute) {
      this.rewind(end, instant.getTime());
    }

    while (this.nextMinute < end) {
      this.nextMinute = this.fill(this.nextMinute, end);
    }
  }

  /**
   * The minutes starting in a range, oldest first.
   */
  minutesWithin(
    startTime: number,
    endTime: number,
  ): readonly SimSqsQueueMinute[] {
    const first = Math.ceil(startTime / millisecondsPerMinute);
    const end = Math.ceil(endTime / millisecondsPerMinute);
    const minutes: SimSqsQueueMinute[] = [];

    for (const run of this.runs) {
      const runEnd = Math.min(run.end, end);

      for (let at = Math.max(run.start, first); at < runEnd; at += 1) {
        minutes.push({
          startedAt: at * millisecondsPerMinute,
          sampledAt: (at + 1) * millisecondsPerMinute,
          depth: run.depth,
        });
      }
    }

    return minutes;
  }

  /**
   * The last minute this queue was sampled in where the depth met a condition.
   */
  lastMinuteWhere(
    matches: (depth: SimSqsQueueDepth) => boolean,
  ): number | undefined {
    const run = this.runs.findLast(({ depth }) => matches(depth));

    return run === undefined
      ? undefined
      : (run.end - 1) * millisecondsPerMinute;
  }

  /**
   * Fill in the minutes from one up to the next change, or up to an end, and
   * answer with the minute to carry on from.
   */
  private fill(minute: number, end: number): number {
    const sampledAt = (minute + 1) * millisecondsPerMinute;
    const depth = this.depthAt(sampledAt);
    const activeUntil = this.lastActiveAt + activeMilliseconds;

    if (!depth.held && sampledAt > activeUntil) {
      return end;
    }

    // An empty queue changes only by becoming inactive.
    const changesAt = depth.held ? depth.changesAt : activeUntil + 1;
    const runEnd = Math.min(
      end,
      Math.ceil(changesAt / millisecondsPerMinute) - 1,
    );

    this.append({ start: minute, end: runEnd, depth });

    if (depth.held) {
      this.lastActiveAt = runEnd * millisecondsPerMinute;
    }

    return runEnd;
  }

  /**
   * Add a run, joining it to the last one where nothing changed between them.
   */
  private append(run: SimSqsQueueRun): void {
    const last = this.runs.at(-1);

    if (last?.end === run.start && isSameDepth(last.depth, run.depth)) {
      this.runs[this.runs.length - 1] = { ...last, end: run.end };

      return;
    }

    this.runs.push(run);
  }

  /**
   * Forget the minutes from one on, for a clock that has been set back.
   */
  private rewind(minute: number, instant: number): void {
    this.runs = this.runs
      .filter((run) => run.start < minute)
      .map((run) => ({ ...run, end: Math.min(run.end, minute) }));
    this.nextMinute = minute;
    this.lastActiveAt = Math.min(this.lastActiveAt, instant);
  }
}

function minuteOf(instant: number): number {
  return Math.floor(instant / millisecondsPerMinute);
}

function isSameDepth(left: SimSqsQueueDepth, right: SimSqsQueueDepth): boolean {
  return (
    left.visible === right.visible &&
    left.notVisible === right.notVisible &&
    left.oldestArrivedAt === right.oldestArrivedAt
  );
}

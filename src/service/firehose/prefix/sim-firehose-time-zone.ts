import { SimFirehoseInvalidArgumentException } from "../error/sim-firehose.error.js";

/**
 * The time zone a destination writes the dates of its Object keys in, which
 * is its `CustomTimeZone` and UTC without one.
 */
export class SimFirehoseTimeZone {
  readonly #format: Intl.DateTimeFormat;

  constructor(public readonly name = "UTC") {
    try {
      this.#format = new Intl.DateTimeFormat("en-US", {
        timeZone: name,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      throw new SimFirehoseInvalidArgumentException(
        `CustomTimeZone ${name} is not a time zone`,
      );
    }
  }

  /**
   * What a clock in this zone reads at an instant, held in the UTC fields of
   * the date it answers with.
   */
  wallClockAt(instant: Date): Date {
    const parts = new Map(
      this.#format
        .formatToParts(instant)
        .map((part) => [part.type, Number(part.value)]),
    );
    const read = (type: Intl.DateTimeFormatPartTypes): number =>
      parts.get(type) ?? 0;

    return new Date(
      Date.UTC(
        read("year"),
        read("month") - 1,
        read("day"),
        read("hour"),
        read("minute"),
        read("second"),
        instant.getUTCMilliseconds(),
      ),
    );
  }
}

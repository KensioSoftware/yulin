# Simulated CloudWatch metrics implementation

This directory contains the simulated CloudWatch metrics implementation: custom metrics, the
datapoints published to them, and the statistics read back over periods.

The guiding decision is that a metric's identity is its namespace, its name and its exact dimension
set together. Real CloudWatch does not roll a custom metric up across dimensions, and following that
is what makes a test here worth writing: a query naming no dimensions reaches the metric published
with none, not the total of every channel, which is exactly the mistake teams make on a dashboard.

Alarms are here too, under `alarm/`. The decision that shapes them is that nothing uses a real
timer: each alarm's next evaluation is scheduled on the background scheduler at the next period
boundary, and every evaluation schedules the one after it. A frozen clock therefore evaluates
nothing, and advancing time walks one evaluation per period and settles before the call returns.

## Entry points

- `sim-cloudwatch.ts` is the main in-memory service object for one account/region scope.
- `index.ts` exports the public CloudWatch simulator API for `@kensio/yulin/cloudwatch`.

A `SimCloudWatch` owns a `SimCloudWatchMetricStore` holding its metrics. The simulator is scoped to
an account and region because real metrics are: a metric published in one region is invisible from
another, and there is no ARN by which to reach one across the boundary.

`SimCloudWatchCommands` holds the wiring, as `SimLogsCommands` does for CloudWatch Logs, so the
facade can stay one method per SDK Command.

## The datapoint model

Everything under `metric/` turns on one decision in `sim-cloudwatch-datapoint.ts`: a stored
datapoint is a count, a total and the two extremes, never a list of values.

That is not a shortcut. A `StatisticValues` datum summarises many observations and never carries the
values behind them, so there is nothing to store individually even if we wanted to. The three input
forms, `Value`, `StatisticValues` and `Values`/`Counts`, all reduce to the same shape in
`command/data/sim-cloudwatch-metric-datum.ts`, and nothing downstream has to know which one was
used.

It also settles what cannot be answered. Percentiles need the individual values, so real CloudWatch
cannot report one for a metric published as a statistic set either. Rather than answer for some
metrics and not others, `ExtendedStatistics` is refused.

## Names are checked loosely on purpose

`sim-cloudwatch-name.ts` accepts any printable ASCII with at least one non-whitespace character,
because that is what real CloudWatch documents for a namespace, a metric name and both halves of a
dimension. A tighter whitelist is tempting and wrong: it refuses names an account accepts, and a
simulator that fails a request AWS would have taken is worse than one that takes a request AWS would
have failed. The narrow rules that do exist are per field, so the leading-colon refusal applies to a
namespace and a dimension name and not to a dimension value.

The same reasoning sets the value range at real CloudWatch's own -2^360 to 2^360. Enforcing it at
the edge is also what makes a stored total safe: the widest batch accepted here is a thousand data
of a hundred and fifty values, so nothing summed from values inside that range can overflow a
double, and no aggregate downstream has to defend against one.

## Periods

`sim-cloudwatch-period.ts` floors a timestamp to a multiple of the period measured from the epoch,
rather than from the request's start time, so the same observation lands in the same bucket whatever
window is asked for. That matches real CloudWatch for every period dividing an hour, which is every
period a test is likely to ask for.

A window includes its start and excludes its end, which is how real CloudWatch reads the two.

## Alarms

`SimCloudWatchAlarmSchedule` owns the clock side. Each alarm keeps one task for its whole life,
because taking a scheduled turn back off the clock is done by task identity: a fresh closure per
evaluation could be scheduled and never cancelled, and a deleted alarm would keep waking up and keep
the simulation from settling.

Evaluation itself is a pure function in `sim-cloudwatch-alarm-evaluation.ts`, taking the periods and
the definition and answering with a state. That is deliberate: the M-of-N rule and the four
`TreatMissingData` treatments are the part worth reading and testing on their own, and none of it
needs a clock or a store to do so.

`sim-cloudwatch-alarm-periods.ts` decides which periods those are: the `evaluationPeriods` complete
periods before the boundary, never the period the clock is standing in, which has not finished. The
window reaches back before the alarm was created, and periods there are as missing as any other,
which is why an alarm with `TreatMissingData: breaching` over a quiet metric fires immediately. Real
CloudWatch does the same.

An alarm's actions fire only on a transition, so an alarm sitting in ALARM across ten periods
notifies once. A failing action never stops the others and never stops the alarm: the state has
already changed by the time actions run, and real CloudWatch does not roll one back because a topic
was missing.

## Authorization

`command/authorize/sim-cloudwatch-authorizer.ts` authorizes every metric action against `*`, because
CloudWatch metrics have no ARN. A policy naming a metric resource is always wrong, and the
authorizer is shaped so that it cannot accidentally start accepting one.

Alarms are the exception: they do have an ARN, so `PutMetricAlarm`, `DeleteAlarms` and
`SetAlarmState` authorize against it, while the two describe operations take no resource-level
permission at all. That split is real CloudWatch's, not a simplification.

`PutMetricData` additionally supplies the namespace to IAM as `cloudwatch:namespace`, which is the
only way a policy can narrow publishing, and the way AWS's own documented policies do it.

## Refusing rather than ignoring

Several inputs real CloudWatch accepts are refused here: metric math expressions, extended
statistics, high-resolution storage, `MaxDatapoints`, and cross-account listing. Each throws
`SimCloudWatchInvalidParameterValueException` with a message saying it is not simulated, which
follows the same call simulated SSM makes for its unsimulated `PutParameter` options.

The reason is the same each time. A dropped `MaxDatapoints` would hand back values at a resolution
real AWS would have widened, and `SUM(errors)/SUM(calls)` quietly answered as `SUM(errors)` would
make a test pass on a number nobody asked for.

A template is treated differently. `cfn/alarm/sim-cfn-alarm-support.ts` skips an alarm this
simulation cannot evaluate and leaves off an action it cannot carry out. Both are recorded, and the
rest of the stack deploys.

`SimCloudWatchInvalidParameterValueException` doing double duty, for both real refusals and
unsimulated input, is deliberate: CloudWatch has no `UnsupportedOperationException` of its own, and
inventing an error name the SDK has never seen would be a worse divergence than reusing this one.

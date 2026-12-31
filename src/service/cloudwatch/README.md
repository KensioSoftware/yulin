# Simulated CloudWatch metrics implementation

This directory contains the simulated CloudWatch metrics implementation: custom metrics, the
datapoints published to them, and the statistics read back over periods.

The guiding decision is that a metric's identity is its namespace, its name and its exact dimension
set together. Real CloudWatch does not roll a custom metric up across dimensions, and following that
is what makes a test here worth writing: a query naming no dimensions reaches the metric published
with none, not the total of every channel, which is exactly the mistake teams make on a dashboard.

Alarms are here too, under `alarm/`. The decision that shapes them is that nothing uses a real
timer. Each alarm's next evaluation is scheduled on the background scheduler at the next minute, and
every evaluation schedules the one after it. A frozen clock evaluates nothing. Advancing time walks
one evaluation per minute and settles before the call returns.

## Entry points

- `sim-cloudwatch.ts` is the main in-memory service object for one account/region scope.
- `index.ts` exports the public CloudWatch simulator API for `@kensio/yulin/cloudwatch`.

A `SimCloudWatch` owns a `SimCloudWatchMetricStore` holding its metrics. The simulator is scoped to
an account and region because real metrics are: a metric published in one region is invisible from
another, and there is no ARN by which to reach one across the boundary.

`SimCloudWatchCommands` holds the wiring, as `SimLogsCommands` does for CloudWatch Logs, so the
facade can stay one method per SDK Command.

## The datapoint model

A stored datapoint in `sim-cloudwatch-datapoint.ts` is a count, a total, the two extremes, and the
values behind them where the caller sent them.

A `StatisticValues` datum summarises many observations and leaves the values out. The three input
forms, `Value`, `StatisticValues` and `Values`/`Counts`, all reduce to one shape in
`command/data/sim-cloudwatch-metric-datum.ts`. Nothing downstream has to know which one was used.

Percentiles and the other extended statistics are worked out from the values. A period with a summary
in it has none, as on real CloudWatch. `sim-cloudwatch-extended-statistic.ts` parses the statistic's
name, and `sim-cloudwatch-stat.ts` reads either kind off a period.

A metric can also have gauges (`sim-cloudwatch-gauge.ts`), attached with the service writer's `observe`.
A gauge belongs to a simulated service and answers with a level for any minute that has passed. The
metric asks it whenever it is read. SQS reports queue depth this way.

## Metric math

`metric-query/` answers the queries of `GetMetricData` and of an alarm's `Metrics`. Both go through
one reader and one evaluator.

`metric-query/math/` parses an expression into nodes before anything is read. A malformed expression,
or one calling a function missing here, is refused whatever the metrics hold. A value is a number, a
series, or a list of series, and an operation between two series keeps the instants both have.

## Names are checked## Names are checked loosely on purpose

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

Evaluation is a pure function in `sim-cloudwatch-alarm-evaluation.ts`. It takes the periods and the
definition and answers with a state. The M-of-N rule and the four `TreatMissingData` treatments are
tested through the tables AWS publishes for them.

`sim-cloudwatch-alarm-periods.ts` decides which periods those are. It reads `evaluationPeriods` and a
few before them, the evaluation range AWS describes. Missing data is treated only where the range
holds fewer datapoints than `evaluationPeriods`. AWS leaves the size of the range out of its docs, and
two extra periods is what its tables imply.

`SimCloudWatchAlarmTransitions` owns a change of state. It records the history, carries out the
actions, sends the EventBridge event and then re-evaluates the composite alarms naming that alarm. A
composite alarm has no schedule of its own. `alarm/composite/` parses its rule into a function from
alarm states to true or false.

`alarm/action/` reaches the other services through `SimCloudWatchAlarmTargets`. Each target is called
as the service principal AWS documents, and the topic's or function's own policy decides.

An alarm's actions fire only on a transition, so an alarm sitting in ALARM across ten periods
notifies once. A failing action never stops the others and never stops the alarm: the state has
already changed by the time actions run, and real CloudWatch does not roll one back because a topic
was missing.

## Authorization

`command/authorize/sim-cloudwatch-authorizer.ts` authorizes every metric action against `*`, because
CloudWatch metrics have no ARN. A policy naming a metric resource is always wrong, and the
authorizer is shaped so that it cannot accidentally start accepting one.

Alarms do have an ARN. The commands that change one alarm authorize against it, with the alarm's tags
as `aws:ResourceTag/<key>`. The two describe operations and `PutCompositeAlarm` authorize against `*`,
following the service authorization reference.

`PutMetricData` additionally supplies the namespace to IAM as `cloudwatch:namespace`, which is the
only way a policy can narrow publishing, and the way AWS's own documented policies do it.

## Refusing rather than ignoring

Inputs real CloudWatch accepts and nothing here acts on are refused with
`SimCloudWatchUnsimulatedInputException`. Anomaly detection, high-resolution storage, action
suppression and cross-account reads are the main ones. A dropped input would make a test pass on a
number or a state nobody asked for.

A template is treated differently. `cfn/alarm/sim-cfn-alarm-support.ts` skips an alarm this
simulation cannot evaluate and leaves off an action it cannot carry out. Both are recorded, and the
rest of the stack deploys.

CloudWatch has no error of its own for an unsupported operation. The exception extends
`SimCloudWatchInvalidParameterValueException`, and its name on the wire is one the SDK knows.

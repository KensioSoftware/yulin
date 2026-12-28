import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { Brand } from "../../../util/brand.type.js";
import type { SimClock } from "../../../util/clock/sim-clock.js";
import type { SimAwsRunAsOwner } from "../../aws/caller/sim-aws-run-as-context.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimCloudWatchServiceWriter } from "../../cloudwatch/write/sim-cloudwatch-service-writer.js";
import type { SimLambdaOutput } from "./logging/sim-lambda-output.js";
import type { SimLogsServiceWriter } from "../../logs/write/sim-logs-service-writer.js";
import type { SimLambdaExecutableCode } from "./code/sim-lambda-executable-code.js";
import type { SimLambdaEnvironment } from "./environment/sim-lambda-environment.js";
import type { SimLambdaEnvironmentConflicts } from "./environment/sim-lambda-environment-conflicts.js";
import type { SimLambdaOutboundHttp } from "./outbound/sim-lambda-outbound-http.js";
import type { SimLambdaFunctionState } from "./sim-lambda-function-configuration.js";
import type { SimLambdaHandler } from "./sim-lambda-handler.type.js";
import type { SimLambdaFunction } from "./sim-lambda-function.js";
import type { SimLambdaFunctionTags } from "./tags/sim-lambda-function-tags.js";
import type { SimLambdaFunctionConcurrency } from "./concurrency/sim-lambda-function-concurrency.js";

import type { SimLambdaFunctionSettings } from "./settings/sim-lambda-function-settings.js";

export type SimLambdaFunctionName = Brand<string, "SimLambdaFunctionName">;

export type SimLambdaFunctionMap = Map<
  SimLambdaFunctionName,
  SimLambdaFunction
>;

export interface SimLambdaFunctionProperties {
  name: SimLambdaFunctionName | string;
  roleArn: string;
  readonly accountRegionScope?: SimAwsAccountRegionScope;
  handlerFunction?: SimLambdaHandler;
  code?: SimLambdaExecutableCode | undefined;
  state?: SimLambdaFunctionState;
  handlerName?: string | undefined;
  runtimeName?: string | undefined;
  description?: string | undefined;
  timeoutSeconds?: number | undefined;
  memorySizeMb?: number | undefined;
  environment?: SimLambdaEnvironment | undefined;
  /**
   * The check that warns about declared variables read too early, shared with
   * every other function of the same simulated Lambda. It reports, as this
   * function is invoked, a difference found earlier whose name has since been
   * read outside an invocation. A function built standalone has none.
   */
  environmentConflicts?: SimLambdaEnvironmentConflicts | undefined;
  /**
   * The queue or topic this function's abandoned asynchronous events are sent
   * to, which is what `DeadLetterConfig.TargetArn` names.
   */
  deadLetterTargetArn?: string | undefined;
  /** How the code was built, and the storage, tracing and logging settings. */
  settings?: SimLambdaFunctionSettings | undefined;
  runAsOwner?: SimAwsRunAsOwner;
  /**
   * The function's tags. A version published from a function is given the
   * function's own, because tags belong to the function and not to a version.
   */
  tags?: SimLambdaFunctionTags | undefined;
  /**
   * The function's reserved concurrency. A version published from a function
   * is given the function's own, because the reservation covers every version.
   */
  concurrency?: SimLambdaFunctionConcurrency | undefined;
  /**
   * The version this is. A function is `$LATEST`, and a version published
   * from one is a copy of it under the number it was published as.
   */
  version?: string | undefined;
  /**
   * Clock this function's invocations measure their remaining time against. A
   * function built standalone, outside a SimAws instance, falls back to the
   * real clock.
   */
  clock?: SimClock | undefined;
  /**
   * Scheduler this function's handler timers and invocation deadline wait on.
   * A function built standalone, outside a SimAws instance, has none, and its
   * handler keeps the host timers and runs for as long as it likes.
   */
  background?: BackgroundScheduler | undefined;
  /**
   * Where this function's handler output is recorded. A function built
   * standalone, outside a SimAws instance, has nowhere to record to and writes
   * only to the host streams.
   */
  logs?: SimLogsServiceWriter | undefined;
  /**
   * Where this function's output goes besides its log group, shared with every
   * other function of the same simulated Lambda. A function built standalone
   * gets settings of its own, which nothing else can reach and which leave the
   * host console printing.
   */
  output?: SimLambdaOutput | undefined;
  /**
   * Where this function's invocations are counted. A function built
   * standalone, outside a SimAws instance, has no simulated CloudWatch to
   * publish `AWS/Lambda` metrics into and counts nothing.
   */
  metrics?: SimCloudWatchServiceWriter | undefined;
  /**
   * Where the HTTP requests this function's code makes to hostnames the
   * simulation serves are answered. A function built standalone, outside a
   * SimAws instance, has no simulation to answer them and reaches the network
   * as any other code would.
   */
  outboundHttp?: SimLambdaOutboundHttp | undefined;
}

import {
  type SimAwsRunAsOwner,
  simAwsRunAsContext,
} from "../../aws/caller/sim-aws-run-as-context.js";
import { simAwsAccountRegionScopeFactory } from "../../aws/sim-aws-account-region-scope.factory.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import {
  DEFAULT_SIM_LAMBDA_MEMORY_SIZE_MB,
  SIM_LAMBDA_LATEST_VERSION,
  DEFAULT_SIM_LAMBDA_TIMEOUT_SECONDS,
  type SimLambdaFunctionArn,
  simLambdaFunctionArn,
  type SimLambdaFunctionConfiguration,
  type SimLambdaFunctionState,
} from "./sim-lambda-function-configuration.js";
import { simLambdaFunctionConfigurationOf } from "./sim-lambda-function-configuration.factory.js";
import {
  type SimLambdaExecutableCode,
  SimLambdaHandlerReferenceCode,
} from "./code/sim-lambda-executable-code.js";
import type { SimLambdaCodePackage } from "./code/sim-lambda-code-package.js";
import type { SimLambdaEnvironment } from "./environment/sim-lambda-environment.js";
import { SimLambdaFunctionExtension } from "./extension/sim-lambda-function-extension.js";
import { SimLambdaFunctionLogging } from "./logging/sim-lambda-function-logging.js";
import { simLambdaPlatformLogged } from "./logging/sim-lambda-platform-log.js";
import type { SimLambdaArchitecture } from "./settings/sim-lambda-architecture.js";
import {
  type SimLambdaFunctionSettings,
  simLambdaDefaultSettings,
} from "./settings/sim-lambda-function-settings.js";
import { SimLambdaFunctionPolicy } from "./policy/sim-lambda-function-policy.js";
import { SimLambdaFunctionTags } from "./tags/sim-lambda-function-tags.js";
import { SimLambdaFunctionUpdates } from "./update/sim-lambda-function-updates.js";
import { SimLambdaFunctionConcurrency } from "./concurrency/sim-lambda-function-concurrency.js";
import { SimLambdaInvocation } from "./invoke/sim-lambda-invocation.js";
import { SimLambdaFunctionMetrics } from "../metric/sim-lambda-function-metrics.js";
import { runSimLambdaInHostScope } from "./invoke/sim-lambda-host-scope.js";
import type { SimLambdaOutboundHttp } from "./outbound/sim-lambda-outbound-http.js";
import { type SimClock, SimRealClock } from "../../../util/clock/sim-clock.js";
import { defaultLambdaHandler } from "./sim-lambda-handler.type.js";
import { simLambdaPublishableMembers } from "./version/sim-lambda-publishable-members.js";
import {
  reconfigureSimLambdaFunction,
  simLambdaUndeclaredEnvironment,
  type SimLambdaFunctionConfigurationUpdate,
} from "./sim-lambda-function-reconfiguration.js";
import type {
  SimLambdaFunctionName,
  SimLambdaFunctionProperties,
} from "./sim-lambda-function.type.js";

export type {
  SimLambdaFunctionName,
  SimLambdaFunctionMap,
} from "./sim-lambda-function.type.js";

/**
 * Simulated Lambda function resource.
 *
 * The function executes a real handler function reference in-process. While
 * the handler runs, the function's execution Role is the ambient simulated
 * caller for the owning SimAws instance, so simulated AWS operations the
 * handler performs are attributed to the execution Role, as on real Lambda.
 */
export class SimLambdaFunction {
  public readonly name: SimLambdaFunctionName;
  public readonly accountRegionScope: SimAwsAccountRegionScope;
  public readonly version: string;

  /**
   * The settings UpdateFunctionConfiguration changes. They are read all over
   * the simulation and written only by updateConfiguration.
   */
  public roleArn: string;
  public handlerName: string | undefined;
  public runtimeName: string | undefined;
  public description: string | undefined;
  public timeoutSeconds: number;
  public memorySizeMb: number;
  public environment: SimLambdaEnvironment;

  /** How the code was built, and the storage, tracing and logging settings. */
  public settings: SimLambdaFunctionSettings;

  /** Where this function's abandoned asynchronous events go, if anywhere. */
  public deadLetterTargetArn: string | undefined;
  /**
   * This function's resource-based policy, which says who may act on it. Only
   * this can allow a principal from another Account.
   */
  public readonly resourcePolicy = new SimLambdaFunctionPolicy();
  /** The function's tags, shared with every version published from it. */
  public readonly tags: SimLambdaFunctionTags;
  /** Where the function stands with the changes made to it. */
  public readonly updates: SimLambdaFunctionUpdates;
  /** The function's reserved concurrency, shared with its versions. */
  public readonly concurrency: SimLambdaFunctionConcurrency;
  /** What this function publishes about its own work into `AWS/Lambda`. */
  public readonly metrics: SimLambdaFunctionMetrics;

  #state: SimLambdaFunctionState;
  #code: SimLambdaExecutableCode;
  private readonly properties: SimLambdaFunctionProperties;
  private readonly runAsOwner: SimAwsRunAsOwner;
  private readonly clock: SimClock;
  private logging: SimLambdaFunctionLogging;
  private readonly extension: SimLambdaFunctionExtension;
  private readonly outboundHttp: SimLambdaOutboundHttp | undefined;

  constructor(properties: SimLambdaFunctionProperties) {
    const {
      name,
      accountRegionScope = simAwsAccountRegionScopeFactory.make(),
      handlerFunction = defaultLambdaHandler,
      code,
      state = "Pending",
      timeoutSeconds = DEFAULT_SIM_LAMBDA_TIMEOUT_SECONDS,
      memorySizeMb = DEFAULT_SIM_LAMBDA_MEMORY_SIZE_MB,
      runAsOwner = this,
      version = SIM_LAMBDA_LATEST_VERSION,
      clock = new SimRealClock(),
      metrics,
    } = properties;
    this.properties = properties;
    this.clock = clock;
    this.updates = new SimLambdaFunctionUpdates(clock);
    this.extension = new SimLambdaFunctionExtension(this, clock);
    this.version = version;
    this.name = name as SimLambdaFunctionName;
    this.roleArn = properties.roleArn;
    this.accountRegionScope = accountRegionScope;
    this.#code = code ?? new SimLambdaHandlerReferenceCode(handlerFunction);
    this.#state = state;
    this.handlerName = properties.handlerName;
    this.runtimeName = properties.runtimeName;
    this.description = properties.description;
    this.timeoutSeconds = timeoutSeconds;
    this.memorySizeMb = memorySizeMb;
    this.settings = properties.settings ?? simLambdaDefaultSettings(name);
    this.environment =
      properties.environment ?? simLambdaUndeclaredEnvironment(this);
    this.deadLetterTargetArn = properties.deadLetterTargetArn;
    this.tags = properties.tags ?? new SimLambdaFunctionTags();
    this.concurrency =
      properties.concurrency ?? new SimLambdaFunctionConcurrency();
    this.runAsOwner = runAsOwner;
    this.outboundHttp = properties.outboundHttp;
    this.metrics = new SimLambdaFunctionMetrics({ metrics, clock });
    this.logging = new SimLambdaFunctionLogging({
      functionName: name,
      version,
      config: this.settings.logging,
      logs: properties.logs,
      output: properties.output,
      clock,
    });
  }

  /** The log group this function's output is recorded to. */
  get logGroupName(): string {
    return this.logging.logGroupName;
  }

  /** Get the current state of this sim Lambda function. */
  get state(): SimLambdaFunctionState {
    return this.#state;
  }

  /** The function's ARN, qualified when this is a published version. */
  get arn(): SimLambdaFunctionArn {
    return simLambdaFunctionArn(
      this.accountRegionScope,
      this.name,
      this.version,
    );
  }

  /**
   * A copy of this function as it stands now, published under a version
   * number, with a description of its own where one is given, and keeping the
   * code, handler, timeout, memory and environment it was published with. It
   * is Active from the start, since the code it copied is already resolved.
   */
  publishedAs(version: string, description?: string): SimLambdaFunction {
    return new SimLambdaFunction({
      ...this.properties,
      ...simLambdaPublishableMembers(this),
      code: this.#code,
      runAsOwner: this.runAsOwner,
      state: "Active",
      description: description ?? this.description,
      version,
    });
  }

  /**
   * Apply a settings change, as UpdateFunctionConfiguration makes one. A
   * version published beforehand keeps the settings it was published with.
   */
  updateConfiguration(update: SimLambdaFunctionConfigurationUpdate): void {
    this.#code = reconfigureSimLambdaFunction(this, update, this.#code);
    this.logging = this.logging.reconfigured(this.settings.logging);
    this.updates.changed();
  }

  /**
   * Replace the code this function runs, as UpdateFunctionCode does. A version
   * published beforehand keeps the code it was published with.
   */
  updateCode(
    code: SimLambdaExecutableCode,
    architecture: SimLambdaArchitecture = this.settings.architecture,
  ): void {
    this.#code = code;
    this.settings = { ...this.settings, architecture };
    this.updates.changed();
  }

  /** The deployment package this function's code came from. */
  get codePackage(): SimLambdaCodePackage {
    return this.#code.codePackage;
  }

  /** Move this sim Lambda function to the Active state. */
  activate(): Promise<void> {
    this.#state = "Active";
    return Promise.resolve();
  }

  /** Get the AWS-like function configuration for this function. */
  configuration(): SimLambdaFunctionConfiguration {
    return simLambdaFunctionConfigurationOf(this);
  }

  /**
   * Invoke this sim Lambda function's handler with an invocation event, as
   * the ARN the caller named (an alias ARN for a call through an alias).
   *
   * The handler and its cold-start imports run as this function's execution
   * Role, the ambient caller for the run-as owner, with its own environment
   * variables. Resolves with the handler result, or rejects with the handler
   * or Runtime.* cold-start error.
   */
  async invoke(
    event: unknown,
    invokedFunctionArn: string = this.arn,
  ): Promise<unknown> {
    const invocation = new SimLambdaInvocation({
      functionName: this.name,
      functionVersion: this.version,
      invokedFunctionArn,
      timeoutSeconds: this.timeoutSeconds,
      memorySizeMb: this.memorySizeMb,
      clock: this.clock,
      background: this.properties.background,
      logGroupName: this.logging.logGroupName,
      logStreamName: this.logging.logStreamName(),
    });

    this.logging.recordFrom(this.#code);
    this.properties.environmentConflicts?.reportReads();

    const logged = async (): Promise<unknown> =>
      await simLambdaPlatformLogged(
        this.logging,
        invocation.platformLog,
        async () =>
          await this.extension.around(
            async () => await this.#code.handlerFunction(),
            async (handler) => await invocation.run(handler, event),
          ),
      );

    return await this.concurrency.run(this.metrics, this, async () =>
      simAwsRunAsContext.run(
        this.runAsOwner,
        { kind: "arn", arn: this.roleArn },
        async () =>
          await this.environment.runWith(
            async () => await this.runInHostScope(logged),
          ),
      ),
    );
  }

  /**
   * Run an invocation with the clock, the HTTP clients and the output streams
   * host-scope code reads from the process bridged to this simulation.
   */
  private async runInHostScope<T>(run: () => Promise<T>): Promise<T> {
    if (!this.#code.runsInHostScope) {
      return await run();
    }

    const { clock, outboundHttp } = this;
    const scope = { clock, outboundHttp, ...this.logging.outputScope() };

    return await runSimLambdaInHostScope(scope, run);
  }
}

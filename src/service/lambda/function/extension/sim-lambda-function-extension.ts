import { AsyncLocalStorage } from "node:async_hooks";
import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimLambdaFunction } from "../sim-lambda-function.js";
import type { SimLambdaHandler } from "../sim-lambda-handler.type.js";
import { SimParametersSecretsExtension } from "./sim-parameters-secrets-extension.js";
import { simParametersSecretsLayerArchitecture } from "./sim-parameters-secrets-layer.js";

/**
 * The extension of the invocation in progress.
 *
 * The clients function code makes requests through are shared by every function
 * of a simulation. The invocation is what says whose `localhost` a request is
 * addressed to, and this follows it across await points.
 */
const running = new AsyncLocalStorage<
  SimParametersSecretsExtension | undefined
>();

/**
 * The AWS Parameters and Secrets Lambda extension beside the handler now
 * running, or nothing where its function has none.
 */
export function runningSimParametersSecretsExtension():
  | SimParametersSecretsExtension
  | undefined {
  return running.getStore();
}

/**
 * Runs one function's handler beside the extension its layers add.
 */
export class SimLambdaFunctionExtension {
  readonly #simFunction: SimLambdaFunction;
  readonly #clock: SimClock;
  #revisionId: string | undefined;
  #extension: SimParametersSecretsExtension | undefined;

  constructor(simFunction: SimLambdaFunction, clock: SimClock) {
    this.#simFunction = simFunction;
    this.#clock = clock;
  }

  /**
   * Load a handler with no extension running, then run it with this function's
   * extension answering on its port.
   *
   * A function without the extension runs with none, including one invoked by
   * the handler of a function that has it.
   */
  async around<T>(
    load: () => SimLambdaHandler | Promise<SimLambdaHandler>,
    run: (handler: SimLambdaHandler) => Promise<T>,
  ): Promise<T> {
    const handler = await running.run(undefined, load);

    return await running.run(this.#started(), run, handler);
  }

  /**
   * The extension, started once for each revision of the function. A change to
   * the code or the settings replaces the execution environment, and the cache
   * goes with it.
   */
  #started(): SimParametersSecretsExtension | undefined {
    const { revisionId } = this.#simFunction.updates;

    if (revisionId !== this.#revisionId) {
      this.#extension = this.#start();
      this.#revisionId = revisionId;
    }

    return this.#extension;
  }

  #start(): SimParametersSecretsExtension | undefined {
    if (!this.#hasLayer()) {
      return undefined;
    }

    return new SimParametersSecretsExtension({
      scope: this.#simFunction.accountRegionScope,
      variables: this.#simFunction.environment.declaredVariables,
      clock: this.#clock,
    });
  }

  /**
   * Whether the function has the layer built for its own architecture. The
   * extension in the other one does not start.
   */
  #hasLayer(): boolean {
    const { accountRegionScope, settings } = this.#simFunction;

    return settings.layerArns.some(
      (layerArn) =>
        simParametersSecretsLayerArchitecture(
          layerArn,
          accountRegionScope.regionName,
        ) === settings.architecture,
    );
  }
}

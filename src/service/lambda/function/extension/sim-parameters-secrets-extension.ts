import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { SimParametersSecretsCache } from "./sim-parameters-secrets-cache.js";
import { SimParametersSecretsSettings } from "./sim-parameters-secrets-settings.js";

/**
 * The names function code reaches its own execution environment by.
 */
const localHostnames: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);

interface SimParametersSecretsExtensionProperties {
  readonly scope: SimAwsAccountRegionScope;
  readonly variables: ReadonlyMap<string, string>;
  readonly clock: SimClock;
}

/**
 * The AWS Parameters and Secrets Lambda extension, running in one function's
 * execution environment.
 *
 * It holds what belongs to that environment, which is the settings it started
 * with and the cache. It listens on no real port. Two functions using the same
 * port number each reach their own.
 */
export class SimParametersSecretsExtension {
  /** The Account and Region it reads parameters and secrets in. */
  readonly scope: SimAwsAccountRegionScope;
  readonly settings: SimParametersSecretsSettings;
  readonly cache: SimParametersSecretsCache;

  constructor(properties: SimParametersSecretsExtensionProperties) {
    this.scope = properties.scope;
    this.settings = new SimParametersSecretsSettings(properties.variables);
    this.cache = new SimParametersSecretsCache({
      clock: properties.clock,
      size: this.settings.cacheSize,
    });
  }

  /**
   * Whether a plain HTTP request to a hostname and port reaches it.
   */
  listensOn(hostname: string, httpPort: number | undefined): boolean {
    return localHostnames.has(hostname) && httpPort === this.settings.httpPort;
  }
}

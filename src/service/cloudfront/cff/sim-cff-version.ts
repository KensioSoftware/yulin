import type { CloudFrontFunction } from "../typings/cloudfront-functions.namespace.js";
import type { SimCloudFrontKeyValueStore } from "../key-value-store/sim-cf-key-value-store.js";
import type { SimCffConfiguration } from "./sim-cff-configuration.js";

/**
 * One version of a CloudFront Function, which is the code it runs and what it
 * says about itself.
 *
 * A Function holds one in DEVELOPMENT and, once published, one in LIVE.
 */
export interface SimCffVersion {
  readonly config: SimCffConfiguration;
  readonly handlerFunction: CloudFrontFunction.Handler;
  readonly keyValueStore: SimCloudFrontKeyValueStore | undefined;
}

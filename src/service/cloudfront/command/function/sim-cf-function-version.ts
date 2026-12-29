import {
  cffFunctionCodeSource,
  CffUint8ArrayFunctionCodeExtractor,
} from "../../cff/function-code-input/cff-function-code-input.js";
import { cffCloudFrontModule } from "../../cff/kvs/cff-cloudfront-module.js";
import { SimCffConfiguration } from "../../cff/sim-cff-configuration.js";
import type { SimCffVersion } from "../../cff/sim-cff-version.js";
import type { SimCloudFrontKeyValueStoreRegistry } from "../../key-value-store/sim-cf-key-value-store-registry.js";
import { assertCffCodeWithinSizeLimit } from "../create-function/create-function-code-size.js";
import { CreateFunctionKeyValueStoreAssociation } from "../create-function/create-function-kvs-association.js";
import type { SimCreateFunctionCommandInput } from "../create-function/create-function.command.js";

interface SimCfFunctionVersionProperties {
  readonly functionName: string;
  readonly functionCode: Uint8Array;
  readonly functionConfig: SimCreateFunctionCommandInput["FunctionConfig"];
  readonly keyValueStores: SimCloudFrontKeyValueStoreRegistry;
  readonly createdTime: Date;
  readonly lastModifiedTime?: Date;
}

/**
 * Build the version of a Function that CreateFunction or UpdateFunction was
 * sent, refusing one CloudFront would refuse.
 */
export function simCfFunctionVersion(
  properties: SimCfFunctionVersionProperties,
): SimCffVersion {
  const { functionName, functionCode, functionConfig } = properties;

  assertCffCodeWithinSizeLimit(functionName, functionCode);

  const keyValueStore = new CreateFunctionKeyValueStoreAssociation(
    properties.keyValueStores,
  ).resolve(functionName, functionConfig);

  // The extractor is given the store so that source code running in the vm
  // sandbox gets a `cf` bound to this version's own association.
  const extractor = new CffUint8ArrayFunctionCodeExtractor(
    functionCode,
    cffCloudFrontModule(keyValueStore),
  );

  return {
    config: new SimCffConfiguration({
      comment: functionConfig?.Comment,
      runtime: functionConfig?.Runtime,
      functionCode: cffFunctionCodeSource(functionCode),
      createdTime: properties.createdTime,
      lastModifiedTime: properties.lastModifiedTime,
    }),
    handlerFunction: extractor.extractHandlerFunction(),
    keyValueStore,
  };
}

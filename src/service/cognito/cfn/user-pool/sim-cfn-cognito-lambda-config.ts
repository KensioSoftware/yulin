import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValue } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import {
  simCognitoTriggerNames,
  simCognitoUnsimulatedTriggers,
} from "../../user-pool/trigger/sim-cognito-trigger-name.js";
import type { SimCfnCognitoPropertyParser } from "../sim-cfn-cognito-property-parser.js";

const path = "LambdaConfig ";

/**
 * The `LambdaConfig` keys that reach CreateUserPool.
 */
const modelledKeys: readonly string[] = [
  ...simCognitoTriggerNames,
  "PreTokenGenerationConfig",
];

/**
 * What each trigger this simulation does not run would have done, by the path
 * the property is recorded under.
 */
export const simCfnCognitoRefusedTriggers: Readonly<Record<string, string>> =
  Object.fromEntries(
    simCognitoUnsimulatedTriggers
      .entries()
      .map(([key, feature]) => [`${path}${key}`, feature]),
  );

interface SimCfnCognitoLambdaConfigProperties {
  readonly resource: SimCfnResource;
  readonly propertyParser: SimCfnCognitoPropertyParser;
}

/**
 * Reads the `LambdaConfig` property of an AWS::Cognito::UserPool Resource.
 *
 * A trigger this simulation does not run is recorded against the Resource and
 * left off the pool, and the pool is created with the rest.
 */
export class SimCfnCognitoLambdaConfig {
  private readonly resource: SimCfnResource;
  private readonly propertyParser: SimCfnCognitoPropertyParser;

  constructor(properties: SimCfnCognitoLambdaConfigProperties) {
    this.resource = properties.resource;
    this.propertyParser = properties.propertyParser;
  }

  /**
   * The triggers the pool is created with, or undefined when the template
   * names none.
   */
  parse(value: SimCfnTemplateValue | undefined): object | undefined {
    const config = this.propertyParser.optionalRecord(
      this.resource,
      value,
      "LambdaConfig",
    );

    if (config === undefined) {
      return undefined;
    }

    this.propertyParser.ignoreUnmodelledKeys(
      this.resource,
      config,
      modelledKeys,
      path,
    );

    return Object.fromEntries(
      Object.entries(config).filter(([key]) => modelledKeys.includes(key)),
    );
  }
}

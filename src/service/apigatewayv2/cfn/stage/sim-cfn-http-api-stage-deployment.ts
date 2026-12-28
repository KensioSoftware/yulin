import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * How a stage that names a Deployment is created without one.
 *
 * On AWS a stage with a `DeploymentId` serves the snapshot that Deployment
 * took. A template's Deployment depends on the routes it is to carry, so the
 * snapshot and the API are the same once the stack has deployed. The stage is
 * created as one that deploys itself.
 */
export class SimCfnHttpApiStageDeployment {
  readonly #resource: SimCfnResource;
  #named = false;

  constructor(resource: SimCfnResource) {
    this.#resource = resource;
  }

  /**
   * Record a `DeploymentId`, giving back the properties left to read.
   */
  recordDeploymentId(
    properties: SimCfnTemplateValueRecord,
  ): SimCfnTemplateValueRecord {
    const { DeploymentId: deploymentId, ...others } = properties;

    if (deploymentId !== undefined) {
      this.#named = true;
      this.#resource.ignoreProperty(
        "DeploymentId",
        "AWS::ApiGatewayV2::Stage property DeploymentId is not applied. " +
          "Deployments are not simulated, and the stage serves the API as it " +
          "stands when a request arrives.",
      );
    }

    return others;
  }

  /**
   * The `AutoDeploy` the stage is created with.
   */
  autoDeploy(declared: boolean | undefined): boolean | undefined {
    return this.#named ? true : declared;
  }
}

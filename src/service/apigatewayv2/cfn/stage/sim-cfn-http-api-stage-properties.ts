import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimCreateStageCommandInput } from "../../command/stage/stage.command.js";
import { SimCfnApiGatewayV2PropertyParser } from "../sim-cfn-api-gateway-v2-property-parser.js";
import { SimCfnHttpApiAccessLogSettingsProperties } from "./sim-cfn-http-api-access-log-settings-properties.js";
import { SimCfnHttpApiStageDeployment } from "./sim-cfn-http-api-stage-deployment.js";
import { SimCfnHttpApiRouteSettingsProperties } from "./sim-cfn-http-api-route-settings-properties.js";

/**
 * The AWS::ApiGatewayV2::Stage properties this simulation deploys.
 *
 * `Tags` is left out, so a template carrying it is recorded and the stage is
 * created untagged. `DeploymentId` is recorded with a reason of its own.
 */
const simulatedProperties = [
  "ApiId",
  "StageName",
  "AutoDeploy",
  "StageVariables",
  "Description",
  "DefaultRouteSettings",
  "RouteSettings",
  "AccessLogSettings",
];

interface SimCfnHttpApiStagePropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * Reads AWS::ApiGatewayV2::Stage CloudFormation properties into the CreateStage
 * input the stage creator needs.
 */
export class SimCfnHttpApiStageProperties {
  private readonly resource: SimCfnResource;
  private readonly properties: SimCfnTemplateValueRecord;
  private readonly propertyParser = new SimCfnApiGatewayV2PropertyParser({
    resourceType: "AWS::ApiGatewayV2::Stage",
    simulated: simulatedProperties,
  });

  private readonly deployment: SimCfnHttpApiStageDeployment;
  private readonly routeSettingsParser: SimCfnHttpApiRouteSettingsProperties;
  private readonly accessLogSettingsParser: SimCfnHttpApiAccessLogSettingsProperties;

  constructor(properties: SimCfnHttpApiStagePropertiesProperties) {
    this.resource = properties.resource;
    this.properties = properties.properties;
    this.routeSettingsParser = new SimCfnHttpApiRouteSettingsProperties({
      resource: this.resource,
      propertyParser: this.propertyParser,
    });
    this.accessLogSettingsParser = new SimCfnHttpApiAccessLogSettingsProperties(
      {
        resource: this.resource,
        propertyParser: this.propertyParser,
      },
    );

    this.deployment = new SimCfnHttpApiStageDeployment(this.resource);
    this.propertyParser.ignoreUnsimulated(
      this.resource,
      this.deployment.recordDeploymentId(this.properties),
    );
  }

  /**
   * The API this stage belongs to, which a template reaches with a `Ref` on
   * its AWS::ApiGatewayV2::Api.
   */
  apiId(): string {
    return this.propertyParser.requiredString(
      this.resource,
      this.properties["ApiId"],
      "ApiId",
    );
  }

  /**
   * The stage's name, which is also what a `Ref` on this Resource returns.
   */
  stageName(): string {
    return this.propertyParser.requiredString(
      this.resource,
      this.properties["StageName"],
      "StageName",
    );
  }

  /**
   * The CreateStage input this Resource asks for.
   *
   * A stage naming a Deployment is created as one that deploys itself. A stage
   * with neither is refused by CreateStage, with the reason. The route settings arrive holding only their throttling members.
   * The ones CreateStage would refuse never reach it from a template.
   */
  createStageInput(): SimCreateStageCommandInput {
    return {
      ApiId: this.apiId(),
      StageName: this.stageName(),
      AutoDeploy: this.deployment.autoDeploy(
        this.propertyParser.optionalBoolean(
          this.resource,
          this.properties["AutoDeploy"],
          "AutoDeploy",
        ),
      ),
      StageVariables: this.propertyParser.optionalStringMap(
        this.resource,
        this.properties["StageVariables"],
        "StageVariables",
      ),
      Description: this.propertyParser.optionalString(
        this.resource,
        this.properties["Description"],
        "Description",
      ),
      DefaultRouteSettings: this.routeSettingsParser.settings(
        this.properties["DefaultRouteSettings"],
        "DefaultRouteSettings",
      ),
      RouteSettings: this.routeSettingsParser.settingsMap(
        this.properties["RouteSettings"],
        "RouteSettings",
      ),
      AccessLogSettings: this.accessLogSettingsParser.settings(
        this.properties["AccessLogSettings"],
        "AccessLogSettings",
      ),
    };
  }
}

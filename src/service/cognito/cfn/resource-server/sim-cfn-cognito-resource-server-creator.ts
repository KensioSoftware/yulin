import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type {
  SimCfnTemplateValue,
  SimCfnTemplateValueRecord,
} from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimCognitoIdentityProvider } from "../../sim-cognito-identity-provider.js";
import type { SimCognitoResourceServerScopeType } from "../../user-pool/resource-server/sim-cognito-resource-server-scopes.js";
import type { SimCognitoResourceServer } from "../../user-pool/resource-server/sim-cognito-resource-server.js";
import { SimCfnCognitoPropertyParser } from "../sim-cfn-cognito-property-parser.js";

interface SimCfnCognitoResourceServerCreatorProperties {
  readonly cognito: SimCognitoIdentityProvider;
}

/**
 * Creates simulated resource servers from AWS::Cognito::UserPoolResourceServer
 * Resources, through the ordinary CreateResourceServer command.
 */
export class SimCfnCognitoResourceServerCreator {
  private readonly cognito: SimCognitoIdentityProvider;
  private readonly propertyParser = new SimCfnCognitoPropertyParser({
    resourceType: "AWS::Cognito::UserPoolResourceServer",
    simulated: ["UserPoolId", "Identifier", "Name", "Scopes"],
  });

  constructor(properties: SimCfnCognitoResourceServerCreatorProperties) {
    this.cognito = properties.cognito;
  }

  /**
   * Create a resource server from its Resource.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimCognitoResourceServer> {
    const required = (name: string): string =>
      this.propertyParser.requiredString(
        resource,
        new Map(Object.entries(properties)).get(name),
        name,
      );
    const userPoolId = required("UserPoolId");
    const identifier = required("Identifier");

    this.propertyParser.ignoreUnsimulated(resource, properties);

    await this.cognito.createResourceServer(
      {
        input: {
          UserPoolId: userPoolId,
          Identifier: identifier,
          Name: required("Name"),
          Scopes: this.scopes(resource, properties["Scopes"]),
        },
      },
      options,
    );

    const server = this.cognito
      .userPool(userPoolId)
      .auth.resourceServers.find(identifier);
    assertDefined(
      server,
      `sim Cognito resource server ${identifier} after CloudFormation creation`,
    );

    return server;
  }

  private scopes(
    resource: SimCfnResource,
    value: SimCfnTemplateValue | undefined,
  ): readonly SimCognitoResourceServerScopeType[] {
    // Wrapping a value that is not a list lets the entry below say what is
    // wrong with it.
    const listed = Array.isArray(value) ? value : [value ?? []].flat();

    return listed.map((entry, index) => {
      const path = `Scopes[${String(index)}]`;
      const scope =
        this.propertyParser.optionalRecord(resource, entry, path) ?? {};

      return {
        ScopeName: this.propertyParser.optionalString(
          resource,
          scope["ScopeName"],
          `${path} ScopeName`,
        ),
        ScopeDescription: this.propertyParser.optionalString(
          resource,
          scope["ScopeDescription"],
          `${path} ScopeDescription`,
        ),
      };
    });
  }
}

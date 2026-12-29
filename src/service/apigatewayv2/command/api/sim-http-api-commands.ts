import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimHttpApiJwtIssuerKeys } from "../../api/authorizer/sim-http-api-jwt-issuer-keys.js";
import { SimHttpApi } from "../../api/sim-http-api.js";
import type { SimHttpApiStore } from "../../api/sim-http-api-store.js";
import type { SimHttpApiDomainStore } from "../../domain/sim-http-api-domain-store.js";
import type { SimHttpApiRegistry } from "../../registry/sim-http-api-registry.js";
import type { SimApiGatewayV2RequestOptions } from "../sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2UnsimulatedInput } from "../sim-api-gateway-v2-unsimulated-input.js";
import { SimWebSocketApiCommands } from "../../websocket/command/sim-web-socket-api-commands.js";
import type { SimHttpApiAccess } from "../sim-http-api-access.js";
import type {
  SimCreateApiCommand,
  SimCreateApiCommandOutput,
  SimDeleteApiCommand,
  SimDeleteApiCommandOutput,
  SimGetApiCommand,
  SimGetApiCommandOutput,
  SimGetApisCommand,
  SimGetApisCommandOutput,
} from "./api.command.js";
import { simHttpApiCorsInput } from "./sim-http-api-cors-input.js";

const acceptedCreateApiOptions = [
  "Name",
  "ProtocolType",
  "Description",
  "DisableExecuteApiEndpoint",
  "CorsConfiguration",
];

interface SimHttpApiCommandsProperties {
  readonly apis: SimHttpApiStore;
  readonly domains: SimHttpApiDomainStore;
  readonly registry: SimHttpApiRegistry;
  readonly access: SimHttpApiAccess;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly background: BackgroundScheduler;
  readonly jwtIssuerKeys: SimHttpApiJwtIssuerKeys;
}

/**
 * The commands addressing APIs themselves.
 */
export class SimHttpApiCommands {
  private readonly apis: SimHttpApiStore;
  private readonly domains: SimHttpApiDomainStore;
  private readonly registry: SimHttpApiRegistry;
  private readonly access: SimHttpApiAccess;
  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly background: BackgroundScheduler;
  private readonly jwtIssuerKeys: SimHttpApiJwtIssuerKeys;
  private readonly webSocketApis: SimWebSocketApiCommands;

  constructor(properties: SimHttpApiCommandsProperties) {
    this.apis = properties.apis;
    this.domains = properties.domains;
    this.registry = properties.registry;
    this.access = properties.access;
    this.accountRegionScope = properties.accountRegionScope;
    this.background = properties.background;
    this.jwtIssuerKeys = properties.jwtIssuerKeys;
    this.webSocketApis = new SimWebSocketApiCommands(properties);
  }

  /**
   * Handle a CreateApi command.
   */
  createApi(
    command: SimCreateApiCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimCreateApiCommandOutput {
    const { input } = command;

    if (input.ProtocolType === "WEBSOCKET") {
      return this.webSocketApis.createApi(input, options);
    }

    const unsimulated = new SimApiGatewayV2UnsimulatedInput("CreateApi");
    unsimulated.refuseUnaccepted(input, acceptedCreateApiOptions);
    const name = unsimulated.require("Name", input.Name);
    unsimulated.require("ProtocolType", input.ProtocolType);
    unsimulated.refuseUnlessOneOf(
      "ProtocolType",
      input.ProtocolType,
      ["HTTP", "WEBSOCKET"],
      "an API has one of these two protocols",
    );

    const cors = simHttpApiCorsInput(input.CorsConfiguration, unsimulated);

    this.access.authorizeCollection("POST", options?.caller);

    const api = new SimHttpApi({
      apiId: this.registry.allocateApiId(this.accountRegionScope.accountId),
      name,
      accountRegionScope: this.accountRegionScope,
      createdDate: this.background.now(),
      jwtIssuerKeys: this.jwtIssuerKeys,
      description: input.Description,
      disableExecuteApiEndpoint: input.DisableExecuteApiEndpoint,
      cors,
    });
    this.apis.add(api);

    return { ...api.view(), $metadata: {} };
  }

  /**
   * Handle a GetApi command.
   */
  getApi(
    command: SimGetApiCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimGetApiCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput("GetApi");
    unsimulated.refuseUnaccepted(command.input, ["ApiId"]);
    const apiId = unsimulated.require("ApiId", command.input.ApiId);

    const api = this.access.api({
      method: "GET",
      apiId,
      caller: options?.caller,
    });

    return { ...api.view(), $metadata: {} };
  }

  /**
   * Handle a GetApis command.
   */
  getApis(
    command: SimGetApisCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimGetApisCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput("GetApis");
    unsimulated.refusePaging(command.input);
    unsimulated.refuseUnaccepted(command.input, []);

    this.access.authorizeCollection("GET", options?.caller);

    return {
      Items: this.apis.list().map((api) => api.view()),
      $metadata: {},
    };
  }

  /**
   * Handle a DeleteApi command.
   *
   * The API's routes, integrations and stages go with it, because they belong
   * to it, and its id stops resolving, because nothing serves it any more.
   *
   * Any API mapping pointing at it goes too. A mapping outliving its API would
   * leave a custom domain serving a base path that answers nothing, and real
   * API Gateway deletes the mappings with the API rather than refusing to
   * delete an API that is mapped.
   */
  deleteApi(
    command: SimDeleteApiCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): SimDeleteApiCommandOutput {
    const unsimulated = new SimApiGatewayV2UnsimulatedInput("DeleteApi");
    unsimulated.refuseUnaccepted(command.input, ["ApiId"]);
    const apiId = unsimulated.require("ApiId", command.input.ApiId);

    const api = this.access.api({
      method: "DELETE",
      apiId,
      caller: options?.caller,
    });

    this.apis.remove(api.apiId);
    this.registry.deregisterApi(api.apiId);
    this.domains.removeMappingsForApi(api.apiId);

    return { $metadata: {} };
  }
}

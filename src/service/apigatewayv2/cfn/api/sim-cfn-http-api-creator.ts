import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimHttpApiView } from "../../api/sim-http-api-view.js";
import type { SimHttpApi } from "../../api/sim-http-api.js";
import type { SimWebSocketApi } from "../../websocket/sim-web-socket-api.js";
import { simCfnFindApi } from "../sim-cfn-api-lookup.js";
import type { SimApiGatewayV2 } from "../../sim-api-gateway-v2.js";
import type { SimCfnHttpApiImports } from "../sim-cfn-http-api-imports.js";
import { SimCfnHttpApiProperties } from "./sim-cfn-http-api-properties.js";
import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";

interface SimCfnHttpApiCreatorProperties {
  readonly apiGatewayV2: SimApiGatewayV2;
  readonly imports: SimCfnHttpApiImports;
}

/**
 * Creates simulated HTTP and WebSocket APIs from AWS::ApiGatewayV2::Api Resources.
 *
 * The API goes through the ordinary CreateApi command, so anything the command
 * refuses is refused here too, with the reason the command gives. An API
 * declared as a `Body` goes through ImportApi instead, which is the same
 * translator an SDK caller importing a document reaches, so a template and an
 * SDK call produce the same API.
 */
export class SimCfnHttpApiCreator {
  private readonly apiGatewayV2: SimApiGatewayV2;
  private readonly imports: SimCfnHttpApiImports;

  constructor(properties: SimCfnHttpApiCreatorProperties) {
    this.apiGatewayV2 = properties.apiGatewayV2;
    this.imports = properties.imports;
  }

  /**
   * Create an API from an AWS::ApiGatewayV2::Api Resource.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimHttpApi | SimWebSocketApi> {
    const apiProperties = new SimCfnHttpApiProperties({
      resource,
      properties,
    });

    const created = await this.created(apiProperties, options);

    if (apiProperties.imported()) {
      this.imports.record(created.ApiId, resource.logicalId);
    }

    const api = simCfnFindApi(this.apiGatewayV2, created.ApiId);
    assertDefined(
      api,
      `sim API Gateway v2 API ${created.ApiId} after CloudFormation creation`,
    );

    return api;
  }

  /**
   * The API this Resource declares, however it declares it.
   */
  private async created(
    apiProperties: SimCfnHttpApiProperties,
    options: SimCfnResourceCallerOptions,
  ): Promise<SimHttpApiView> {
    if (apiProperties.imported()) {
      return await this.importedApi(apiProperties, options);
    }

    return await this.apiGatewayV2.createApi(
      { input: apiProperties.createApiInput() },
      options,
    );
  }

  /**
   * Import the document this Resource declares, then apply the properties
   * ImportApi does not take. An API whose properties are refused is deleted
   * again, since the failed Resource holds nothing a teardown could delete.
   */
  private async importedApi(
    apiProperties: SimCfnHttpApiProperties,
    options: SimCfnResourceCallerOptions,
  ): Promise<SimHttpApiView> {
    const imported = await this.apiGatewayV2.importApi(
      { input: apiProperties.importApiInput() },
      options,
    );
    const update = apiProperties.updateImportedApiInput(imported.ApiId);

    if (update === undefined) {
      return imported;
    }

    try {
      return await this.apiGatewayV2.updateApi({ input: update }, options);
    } catch (error) {
      await this.apiGatewayV2.deleteApi({ input: { ApiId: imported.ApiId } });
      throw error;
    }
  }
}

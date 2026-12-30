import type * as simApiGatewayV2Commands from "./command/sim-api-gateway-v2-command.types.js";
import type { SimApiGatewayV2RequestOptions } from "./command/sim-api-gateway-v2-request-options.js";
import { SimApiGatewayV2CustomDomains } from "./sim-api-gateway-v2-custom-domains.js";

/**
 * The WebSocket API route response operations of simulated API Gateway v2.
 */
export abstract class SimApiGatewayV2RouteResponses extends SimApiGatewayV2CustomDomains {
  /**
   * Handle a CreateRouteResponse Command from the SDK.
   */
  async createRouteResponse(
    command: simApiGatewayV2Commands.SimCreateRouteResponseCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): Promise<simApiGatewayV2Commands.SimCreateRouteResponseCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.routeResponses.createRouteResponse(command, options);
  }

  /**
   * Handle a GetRouteResponses Command from the SDK.
   */
  async getRouteResponses(
    command: simApiGatewayV2Commands.SimGetRouteResponsesCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): Promise<simApiGatewayV2Commands.SimGetRouteResponsesCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.routeResponses.getRouteResponses(command, options);
  }

  /**
   * Handle a DeleteRouteResponse Command from the SDK.
   */
  async deleteRouteResponse(
    command: simApiGatewayV2Commands.SimDeleteRouteResponseCommand,
    options?: SimApiGatewayV2RequestOptions,
  ): Promise<simApiGatewayV2Commands.SimDeleteRouteResponseCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.routeResponses.deleteRouteResponse(command, options);
  }
}

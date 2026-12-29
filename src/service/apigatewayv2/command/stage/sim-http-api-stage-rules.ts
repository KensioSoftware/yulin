import { simHttpApiDefaultStageName } from "../../api/stage/sim-http-api-stage.js";
import type { SimApiGatewayV2Api } from "../../api/sim-api-gateway-v2-api.js";
import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Conflict,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";

import type { SimCreateStageCommandInput } from "./stage.command.js";

/**
 * A stage name other than `$default`: alphanumerics, hyphens and underscores,
 * up to 128 characters, which is what real API Gateway accepts.
 */
const stageName = /^[\w-]{1,128}$/;

/**
 * The rules a stage has to satisfy before an API will hold it.
 */
export class SimHttpApiStageRules {
  /**
   * Read a stage name, or refuse it.
   *
   * A stage name reaches the URL of every request the stage serves, so a name
   * that could not appear in a path is refused here rather than becoming a
   * stage nothing can reach.
   */
  requireStageName(name: string): string {
    if (name === simHttpApiDefaultStageName || stageName.test(name)) {
      return name;
    }

    throw new SimApiGatewayV2BadRequest(
      `Stage name '${name}' is not a stage name: a stage is either $default ` +
        `or up to 128 alphanumerics, hyphens and underscores`,
    );
  }

  /**
   * Refuse a stage that does not deploy itself.
   *
   * A stage without `AutoDeploy` serves whichever Deployment it was given, and
   * nothing here creates Deployments. Such a stage would serve every request
   * on real AWS from a deployment that never happened, which is a 404 there
   * and would be a working API here, so the stage is refused instead.
   */
  requireAutoDeploy(autoDeploy: boolean | undefined): void {
    if (autoDeploy === true) {
      return;
    }

    throw new SimApiGatewayV2Unsimulated(
      "CreateStage requires AutoDeploy: true, because Deployments are not " +
        "simulated and a stage that does not deploy itself would serve " +
        "nothing on real AWS",
    );
  }

  /**
   * Refuse a stage a WebSocket API cannot have.
   *
   * A WebSocket client connects to `wss://<api>/<stage>`, and `$default` is
   * the HTTP API stage served with no name in the path. AWS documents no
   * refusal of a WebSocket `$default`, and a template declaring one has its
   * stage skipped. An access log is written per request here, and a WebSocket
   * stage writes one per connection event.
   */
  requireProtocolStage(
    api: SimApiGatewayV2Api,
    input: SimCreateStageCommandInput,
  ): void {
    if (api.protocolType === "HTTP") {
      return;
    }

    if (input.StageName === simHttpApiDefaultStageName) {
      throw new SimApiGatewayV2Unsimulated(
        "A WebSocket API has no $default stage: its clients name the stage " +
          "in the URL they connect to",
      );
    }

    if (input.AccessLogSettings !== undefined) {
      throw new SimApiGatewayV2Unsimulated(
        "CreateStage AccessLogSettings on a WebSocket API is not simulated",
      );
    }
  }

  /**
   * Ensure the API does not already have a stage of this name, which real API
   * Gateway answers with a conflict.
   */
  requireUnusedStageName(httpApi: SimApiGatewayV2Api, stageName: string): void {
    if (httpApi.stages.find(stageName) !== undefined) {
      throw new SimApiGatewayV2Conflict(
        `API ${httpApi.apiId} already has a stage named ${stageName}`,
      );
    }
  }
}

import { jsonStringify } from "../../../util/type-guard/json.js";
import type { SimAwsAccountRegionContainer } from "../../aws/sim-aws-account-region-scope.js";
import { makeSimAwsAccountRootPrincipal } from "../../aws/caller/sim-aws-account-root-principal.js";
import type { SimEcsEvent, SimEcsEventBus } from "./sim-ecs-event-bus.js";

interface SimAwsEcsEventBusProperties {
  readonly scope: SimAwsAccountRegionContainer;
}

/**
 * Sends ECS events to the default event bus of the Account and Region.
 *
 * EventBridge is looked up when an event is sent. It has ECS targets of its
 * own, so neither service can be built before the other.
 */
export class SimAwsEcsEventBus implements SimEcsEventBus {
  private readonly scope: SimAwsAccountRegionContainer;

  constructor(properties: SimAwsEcsEventBusProperties) {
    this.scope = properties.scope;
  }

  /**
   * Put one event on the default event bus, as ECS itself does.
   */
  async send(event: SimEcsEvent): Promise<void> {
    await this.scope.eventBridge().putEvents(
      {
        input: {
          Entries: [
            {
              Source: "aws.ecs",
              DetailType: event.detailType,
              Time: event.time,
              Resources: [...event.resources],
              Detail: jsonStringify(event.detail),
            },
          ],
        },
      },
      {
        caller: makeSimAwsAccountRootPrincipal(
          this.scope.accountRegionScope.accountId,
        ),
      },
    );
  }
}

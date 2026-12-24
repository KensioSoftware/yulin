import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimIamInterServiceAuthZ } from "../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type { SimEventBusStore } from "../bus/sim-event-bus-store.js";
import {
  type SimEventBridgeElsewhere,
  SimEventBridgeInboundEvents,
} from "../routing/sim-event-bridge-inbound-events.js";
import { SimEventBridgePermissionCommands } from "./permission/sim-event-bridge-permission-commands.js";
import { SimEventBridgeEntryBuses } from "./put-events/sim-event-bridge-entry-buses.js";
import { SimEventBridgeRouter } from "../routing/sim-event-bridge-router.js";
import type { SimEventBridgeDeliveryTargets } from "../delivery/sim-event-bridge-delivery.js";
import { SimEventBridgeNoDeliveryTargets } from "../delivery/sim-event-bridge-no-delivery-targets.js";
import type { SimEventRuleStore } from "../rule/sim-event-rule-store.js";
import type { SimEventTargetStore } from "../target/sim-event-target-store.js";
import { SimEventBridgeRuleSchedules } from "../schedule/sim-event-bridge-rule-schedules.js";
import { SimEventBridgeAuthorizer } from "./authorize/sim-event-bridge-authorizer.js";
import { SimEventBridgeBusAccess } from "./bus/sim-event-bridge-bus-access.js";
import { SimEventBridgeBusCommands } from "./bus/sim-event-bridge-bus-commands.js";
import { SimEventBridgeCreateEventBus } from "./bus/sim-event-bridge-create-event-bus.js";
import { SimEventBridgeDeleteEventBus } from "./bus/sim-event-bridge-delete-event-bus.js";
import type { SimPartnerEventSourceStore } from "../source/sim-partner-event-source-store.js";
import { SimEventBridgePartnerBus } from "./bus/sim-event-bridge-partner-bus.js";
import { SimEventBridgePutEvents } from "./put-events/sim-event-bridge-put-events.js";
import { SimEventBridgePutRule } from "./rule/sim-event-bridge-put-rule.js";
import { SimEventBridgeRuleAccess } from "./rule/sim-event-bridge-rule-access.js";
import { SimEventBridgeDeleteRule } from "./rule/sim-event-bridge-delete-rule.js";
import { SimEventBridgeRuleCommands } from "./rule/sim-event-bridge-rule-commands.js";
import { SimEventBridgeTestEventPattern } from "./rule/sim-event-bridge-test-event-pattern.js";
import { SimEventBridgeDescribeEventSource } from "./source/sim-event-bridge-describe-event-source.js";
import { SimEventBridgePutPartnerEvents } from "./source/sim-event-bridge-put-partner-events.js";
import { simEventBridgeTagConditionIam } from "./tag/sim-event-bridge-resource-tags.js";
import { SimEventBridgeTagCommands } from "./tag/sim-event-bridge-tag-commands.js";
import { SimEventBridgePutTargets } from "./target/sim-event-bridge-put-targets.js";
import { SimEventBridgeTargetCommands } from "./target/sim-event-bridge-target-commands.js";

interface SimEventBridgeCommandsProperties {
  readonly buses: SimEventBusStore;
  readonly rules: SimEventRuleStore;
  readonly targets: SimEventTargetStore;
  readonly partnerSources: SimPartnerEventSourceStore;
  readonly deliveryTargets?: SimEventBridgeDeliveryTargets | undefined;
  readonly elsewhere?: SimEventBridgeElsewhere | undefined;
  readonly iam: SimIamInterServiceAuthZ;
  readonly background: BackgroundScheduler;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Every command handler one simulated EventBridge scope delegates to.
 *
 * The wiring lives here rather than in the facade so that `SimEventBridge`
 * stays what it is meant to be: state and delegation. Which handler shares
 * which collaborator is a fact about the handlers, not about the service
 * object in front of them.
 */
export class SimEventBridgeCommands {
  public readonly busCreation: SimEventBridgeCreateEventBus;
  public readonly busDeletion: SimEventBridgeDeleteEventBus;
  public readonly buses: SimEventBridgeBusCommands;
  public readonly putEvents: SimEventBridgePutEvents;
  public readonly putPartnerEvents: SimEventBridgePutPartnerEvents;
  public readonly eventSources: SimEventBridgeDescribeEventSource;
  public readonly ruleCreation: SimEventBridgePutRule;
  public readonly rules: SimEventBridgeRuleCommands;
  public readonly ruleDeletion: SimEventBridgeDeleteRule;
  public readonly patternTest: SimEventBridgeTestEventPattern;
  public readonly targetCreation: SimEventBridgePutTargets;
  public readonly targets: SimEventBridgeTargetCommands;
  public readonly router: SimEventBridgeRouter;
  public readonly schedules: SimEventBridgeRuleSchedules;
  public readonly permissions: SimEventBridgePermissionCommands;
  public readonly inboundEvents: SimEventBridgeInboundEvents;
  public readonly tags: SimEventBridgeTagCommands;

  constructor(properties: SimEventBridgeCommandsProperties) {
    const {
      buses,
      rules,
      targets,
      partnerSources,
      accountRegionScope,
      background,
    } = properties;
    const authorizer = new SimEventBridgeAuthorizer({
      iam: simEventBridgeTagConditionIam(properties.iam, buses, rules),
      buses,
    });
    const access = new SimEventBridgeBusAccess({
      buses,
      authorizer,
      accountRegionScope,
    });
    const ruleAccess = new SimEventBridgeRuleAccess({
      rules,
      buses: access,
      authorizer,
      accountRegionScope,
    });

    this.busCreation = new SimEventBridgeCreateEventBus({
      buses,
      access,
      partnerBus: new SimEventBridgePartnerBus(partnerSources),
      accountRegionScope,
      clock: background,
    });
    this.busDeletion = new SimEventBridgeDeleteEventBus({
      buses,
      rules,
      access,
    });
    this.buses = new SimEventBridgeBusCommands({ buses, access });
    this.router = new SimEventBridgeRouter({
      buses,
      rules,
      targets,
      endpoints:
        properties.deliveryTargets ?? new SimEventBridgeNoDeliveryTargets(),
      background,
      accountId: accountRegionScope.accountId,
    });
    this.schedules = new SimEventBridgeRuleSchedules({
      rules,
      router: this.router,
      background,
      accountRegionScope,
    });
    this.permissions = new SimEventBridgePermissionCommands(access);
    this.inboundEvents = new SimEventBridgeInboundEvents({
      access,
      router: this.router,
    });
    this.putEvents = new SimEventBridgePutEvents({
      buses: new SimEventBridgeEntryBuses({
        access,
        router: this.router,
        elsewhere: properties.elsewhere,
      }),
      accountRegionScope,
      clock: background,
    });
    this.putPartnerEvents = new SimEventBridgePutPartnerEvents({
      sources: partnerSources,
      accountRegionScope,
      clock: background,
      router: this.router,
    });
    this.eventSources = new SimEventBridgeDescribeEventSource({
      sources: partnerSources,
      buses,
      authorizer,
      accountRegionScope,
    });
    this.ruleCreation = new SimEventBridgePutRule({
      rules,
      access: ruleAccess,
      schedules: this.schedules,
      accountRegionScope,
    });
    this.rules = new SimEventBridgeRuleCommands({
      rules,
      access: ruleAccess,
    });
    this.ruleDeletion = new SimEventBridgeDeleteRule({
      rules,
      targets,
      access: ruleAccess,
    });
    this.patternTest = new SimEventBridgeTestEventPattern({ authorizer });
    this.tags = new SimEventBridgeTagCommands({ buses, rules, authorizer });
    this.targetCreation = new SimEventBridgePutTargets({
      targets,
      access: ruleAccess,
    });
    this.targets = new SimEventBridgeTargetCommands({
      rules,
      targets,
      access: ruleAccess,
    });
  }
}

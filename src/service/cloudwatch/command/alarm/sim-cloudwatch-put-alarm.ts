import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import {
  simIamTagOnCreate,
  type SimIamCreateTag,
} from "../../../iam/tag/sim-iam-tag-on-create.js";
import {
  SimCloudWatchAlarm,
  type SimCloudWatchAnyAlarm,
} from "../../alarm/sim-cloudwatch-alarm.js";
import type {
  SimCloudWatchAlarmDefinition,
  SimCloudWatchAlarmSettings,
  SimCloudWatchCompositeAlarmDefinition,
} from "../../alarm/sim-cloudwatch-alarm-definition.js";
import { SimCloudWatchValidationError } from "../../error/sim-cloudwatch.error.js";
import { simCloudWatchAlarmActionConditions } from "../authorize/sim-cloudwatch-authorizer.js";
import type { SimCloudWatchRequestOptions } from "../sim-cloudwatch-request-options.js";
import { simCloudWatchTagPairs } from "../tag/sim-cloudwatch-tag-pairs.js";
import type {
  SimPutCompositeAlarmCommand,
  SimPutCompositeAlarmCommandOutput,
  SimPutMetricAlarmCommand,
  SimPutMetricAlarmCommandOutput,
} from "./alarm.command.js";
import type { SimCloudWatchAlarmContext } from "./sim-cloudwatch-alarm-context.js";
import { readSimCloudWatchAlarmDefinition } from "./sim-cloudwatch-alarm-input.js";
import {
  readSimCloudWatchCompositeAlarmDefinition,
  requireSimCloudWatchChildren,
} from "./sim-cloudwatch-composite-alarm-input.js";

const tagResourceAction = "cloudwatch:TagResource";

/**
 * The commands that create alarms, or give one that exists a new
 * configuration.
 *
 * An existing alarm keeps its state, history and tags across the change. The
 * tags in a request that updates an alarm are ignored, as they are on real
 * CloudWatch.
 */
export class SimCloudWatchPutAlarm {
  readonly #context: SimCloudWatchAlarmContext;

  constructor(context: SimCloudWatchAlarmContext) {
    this.#context = context;
  }

  /**
   * Create or update a metric alarm, and evaluate it from the next minute.
   */
  putMetricAlarm(
    command: SimPutMetricAlarmCommand,
    options?: SimCloudWatchRequestOptions,
  ): SimPutMetricAlarmCommandOutput {
    const { alarms, authorizer, accountRegionScope, schedule } = this.#context;
    const definition = readSimCloudWatchAlarmDefinition(
      command.input,
      accountRegionScope.accountId,
    );
    const { alarmName } = definition;

    this.#authorize(
      "cloudwatch:PutMetricAlarm",
      definition,
      command.input.Tags,
      (action, conditions) =>
        authorizer.authorizeAlarm(
          action,
          alarmName,
          options?.caller,
          conditions,
        ),
    );

    const existing = alarms.find(alarmName);

    if (existing === undefined) {
      this.#refuseTakenName(alarmName);
    } else {
      existing.redefine(definition, this.#context.clock.now());
    }

    schedule.start(existing ?? this.#create(definition, command.input.Tags));

    return { $metadata: {} };
  }

  /**
   * Create or update a composite alarm, and evaluate its rule.
   *
   * Real CloudWatch grants this action on `*` alone. Tagging the new alarm is
   * granted on the alarm.
   */
  async putCompositeAlarm(
    command: SimPutCompositeAlarmCommand,
    options?: SimCloudWatchRequestOptions,
  ): Promise<SimPutCompositeAlarmCommandOutput> {
    const { alarms, authorizer, transitions, clock } = this.#context;
    const definition = readSimCloudWatchCompositeAlarmDefinition(
      command.input,
      this.#context.accountRegionScope,
    );
    const { alarmName } = definition;

    this.#authorize(
      "cloudwatch:PutCompositeAlarm",
      definition,
      command.input.Tags,
      (action, conditions) => {
        if (action === tagResourceAction) {
          authorizer.authorizeAlarm(
            action,
            alarmName,
            options?.caller,
            conditions,
          );
        } else {
          authorizer.authorize(action, options?.caller, conditions);
        }
      },
    );

    const existing = alarms.findComposite(alarmName);

    if (existing === undefined) {
      this.#refuseTakenName(alarmName);
    }

    requireSimCloudWatchChildren(definition, alarms);

    await (existing === undefined
      ? transitions.evaluate(
          this.#create(definition, command.input.Tags),
          "created",
          clock.now(),
        )
      : transitions.redefine(existing, definition, clock.now()));

    return { $metadata: {} };
  }

  #authorize(
    putAction: string,
    settings: SimCloudWatchAlarmSettings,
    tags: readonly SimIamCreateTag[] | undefined,
    decide: (action: string, conditions: SimIamConditions) => void,
  ): void {
    const isNew =
      this.#context.alarms.findAny(settings.alarmName) === undefined;
    const { actions, conditions } = simIamTagOnCreate(
      putAction,
      tagResourceAction,
      isNew ? tags : undefined,
    );

    for (const action of actions) {
      decide(action, {
        ...conditions,
        ...simCloudWatchAlarmActionConditions(settings),
      });
    }
  }

  /** A metric alarm and a composite alarm cannot share a name. */
  #refuseTakenName(alarmName: string): void {
    if (this.#context.alarms.findAny(alarmName) !== undefined) {
      throw new SimCloudWatchValidationError(
        `An alarm of another type is already named ${alarmName}.`,
      );
    }
  }

  #create<
    Definition extends
      | SimCloudWatchAlarmDefinition
      | SimCloudWatchCompositeAlarmDefinition,
  >(
    definition: Definition,
    tags: readonly SimIamCreateTag[] | undefined,
  ): SimCloudWatchAlarm<Definition> {
    const alarm = new SimCloudWatchAlarm<Definition>({
      definition,
      accountRegionScope: this.#context.accountRegionScope,
      createdAt: this.#context.clock.now(),
    });

    alarm.tags.apply(simCloudWatchTagPairs(tags));
    this.#context.alarms.put(alarm as unknown as SimCloudWatchAnyAlarm);

    return alarm;
  }
}

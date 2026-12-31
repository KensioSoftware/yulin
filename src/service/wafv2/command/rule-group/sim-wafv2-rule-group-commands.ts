import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { SimWafInvalidParameterException } from "../../error/sim-wafv2.error.js";
import type { SimWafReferences } from "../../resource/sim-waf-references.js";
import type { SimWafResourceStore } from "../../resource/sim-waf-resource-store.js";
import { SimWafRuleGroup } from "../../rule-group/sim-waf-rule-group.js";
import type { SimWafRuleGroupConfiguration } from "../../rule-group/sim-waf-rule-group.type.js";
import { requiredSimWafScope } from "../../scope/sim-waf-scope.js";
import { simWafArnParts } from "../../sim-wafv2-arn.js";
import type { SimWafWebAclRuleScope } from "../../web-acl/sim-waf-rule.type.js";
import { simWafAuthorizeCreate } from "../authorize/sim-wafv2-authorize-create.js";
import type { SimWafAuthorizer } from "../authorize/sim-wafv2-authorizer.js";
import {
  checkedSimWafDescription,
  requiredSimWafName,
} from "../sim-wafv2-input.js";
import { SimWafPage } from "../sim-wafv2-page.js";
import type { SimWafRequestOptions } from "../sim-wafv2-request-options.js";
import {
  requireSimWafResource,
  type SimWafResourceInput,
} from "../sim-wafv2-resource-lookup.js";
import type {
  SimCreateRuleGroupCommand,
  SimCreateRuleGroupCommandOutput,
  SimDeleteRuleGroupCommand,
  SimDeleteRuleGroupCommandOutput,
  SimGetRuleGroupCommand,
  SimGetRuleGroupCommandInput,
  SimGetRuleGroupCommandOutput,
  SimListRuleGroupsCommand,
  SimListRuleGroupsCommandOutput,
  SimUpdateRuleGroupCommand,
  SimUpdateRuleGroupCommandOutput,
  SimWafRuleGroupWriteInput,
} from "./rule-group.command.js";
import { simWafRuleGroupOutput } from "./sim-wafv2-rule-group-output.js";

interface SimWafRuleGroupCommandsProperties {
  readonly ruleScope: SimWafWebAclRuleScope;
  readonly references: SimWafReferences;
  readonly authorizer: SimWafAuthorizer;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The commands that make, read, list, change and remove rule groups.
 *
 * The rules are compiled where the group is written, as a web ACL's are. A
 * rule this simulation cannot evaluate is held and reported the same way.
 */
export class SimWafRuleGroupCommands {
  readonly #ruleScope: SimWafWebAclRuleScope;
  readonly #ruleGroups: SimWafResourceStore<SimWafRuleGroup>;
  readonly #references: SimWafReferences;
  readonly #authorizer: SimWafAuthorizer;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimWafRuleGroupCommandsProperties) {
    this.#ruleScope = properties.ruleScope;
    this.#ruleGroups = properties.ruleScope.ruleGroups;
    this.#references = properties.references;
    this.#authorizer = properties.authorizer;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  /**
   * Make a rule group from a capacity and a list of rules.
   *
   * What the rules add up to is not held against the capacity. The sum here
   * can come out over what AWS charges, and a group AWS would take has to be
   * taken.
   */
  createRuleGroup(
    command: SimCreateRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): SimCreateRuleGroupCommandOutput {
    const { input } = command;
    const configuration = configurationOf(input);
    const ruleGroup = new SimWafRuleGroup({
      ...this.#ruleScope,
      holdsMissingReferences: options?.holdsMissingReferences,
      name: requiredSimWafName(input.Name),
      scope: requiredSimWafScope(
        input.Scope,
        this.#accountRegionScope.regionName,
      ),
      accountRegionScope: this.#accountRegionScope,
      description: configuration.description,
      capacity: requiredCapacity(input.Capacity),
      configuration,
      tags: input.Tags,
    });

    simWafAuthorizeCreate(
      this.#authorizer,
      "wafv2:CreateRuleGroup",
      ruleGroup.arn,
      input.Tags,
      options?.caller,
    );

    return {
      $metadata: {},
      Summary: this.#ruleGroups.add(ruleGroup).summary(),
    };
  }

  /**
   * Read one rule group, by its name, scope and id or by its ARN.
   */
  getRuleGroup(
    command: SimGetRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): SimGetRuleGroupCommandOutput {
    const ruleGroup = this.require(
      resourceInput(command.input, this.#accountRegionScope),
      "wafv2:GetRuleGroup",
      options,
    );

    return {
      $metadata: {},
      LockToken: ruleGroup.lockToken,
      RuleGroup: simWafRuleGroupOutput(ruleGroup),
    };
  }

  /**
   * Write a new set of rules over a rule group.
   */
  updateRuleGroup(
    command: SimUpdateRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): SimUpdateRuleGroupCommandOutput {
    const { input } = command;
    const configuration = configurationOf(input);
    const ruleGroup = this.require(input, "wafv2:UpdateRuleGroup", options);

    ruleGroup.reconfigure(configuration, input.LockToken);

    return { $metadata: {}, NextLockToken: ruleGroup.lockToken };
  }

  /**
   * List the rule groups in one scope, in the order they were created.
   */
  listRuleGroups(
    command: SimListRuleGroupsCommand,
    options?: SimWafRequestOptions,
  ): SimListRuleGroupsCommandOutput {
    const scope = requiredSimWafScope(
      command.input.Scope,
      this.#accountRegionScope.regionName,
    );

    this.#authorizer.authorizeNoResource(
      "wafv2:ListRuleGroups",
      options?.caller,
    );

    const page = new SimWafPage({
      listed: this.#ruleGroups.all(scope),
      limit: command.input.Limit,
      nextMarker: command.input.NextMarker,
    });

    return {
      $metadata: {},
      RuleGroups: page.items.map((ruleGroup) => ruleGroup.summary()),
      NextMarker: page.nextMarker,
    };
  }

  /**
   * Remove a rule group, refusing one a web ACL still runs.
   */
  deleteRuleGroup(
    command: SimDeleteRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): SimDeleteRuleGroupCommandOutput {
    const ruleGroup = this.require(
      command.input,
      "wafv2:DeleteRuleGroup",
      options,
    );

    this.#references.refuseReferenced(ruleGroup);
    ruleGroup.takeLock(command.input.LockToken);
    this.#ruleGroups.remove(ruleGroup);

    return { $metadata: {} };
  }

  private require(
    input: SimWafResourceInput,
    action: string,
    options: SimWafRequestOptions | undefined,
  ): SimWafRuleGroup {
    return requireSimWafResource({
      store: this.#ruleGroups,
      input,
      kind: "rulegroup",
      action,
      authorizer: this.#authorizer,
      accountRegionScope: this.#accountRegionScope,
      caller: options?.caller,
    });
  }
}

function configurationOf(
  input: SimWafRuleGroupWriteInput,
): SimWafRuleGroupConfiguration {
  return {
    // Copied, since every web ACL that runs the group compiles them again.
    rules: structuredClone(input.Rules),
    customResponseBodies: structuredClone(input.CustomResponseBodies),
    visibilityConfig: input.VisibilityConfig,
    description: checkedSimWafDescription(input.Description),
  };
}

/**
 * How a read names its rule group, taken out of the ARN when it gave one.
 *
 * An ARN in another account or Region is refused. Its name and id could be
 * those of a group here.
 */
function resourceInput(
  input: SimGetRuleGroupCommandInput,
  { accountId, regionName }: SimAwsAccountRegionScope,
): SimWafResourceInput {
  const parts = simWafArnParts(input.ARN ?? "");

  if (parts === undefined) {
    return input;
  }

  if (parts.accountId !== accountId || parts.regionName !== regionName) {
    throw new SimWafInvalidParameterException(
      `Error reason: The rule group is in ${parts.accountId} ` +
        `${parts.regionName}, and this request was made in ${accountId} ` +
        `${regionName}., field: RESOURCE_ARN, parameter: ${String(input.ARN)}`,
    );
  }

  return { Name: parts.name, Scope: parts.scope, Id: parts.id };
}

function requiredCapacity(capacity: number | undefined): number {
  if (
    capacity === undefined ||
    !Number.isSafeInteger(capacity) ||
    capacity < 1
  ) {
    throw new SimWafInvalidParameterException(
      `Error reason: A rule group needs a Capacity of at least 1, field: ` +
        `RULE_GROUP, parameter: ${String(capacity)}`,
    );
  }

  return capacity;
}

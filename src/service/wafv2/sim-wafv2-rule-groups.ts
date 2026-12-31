import type { SimWafClientOrigins } from "./address/sim-waf-client-origins.js";
import type * as simWafCommands from "./command/sim-wafv2-command.types.js";
import type { SimWafRequestOptions } from "./command/sim-wafv2-request-options.js";
import type { SimWafRuleGroup } from "./rule-group/sim-waf-rule-group.js";
import { SimWafSets } from "./sim-wafv2-sets.js";

/**
 * The commands addressing rule groups, the tags on any WAFv2 resource and the
 * addresses a rate-based rule is limiting.
 *
 * `SimWafV2` extends this for the reason it extends `SimWafSets`. The facade
 * grows by one method for every operation added.
 */
export abstract class SimWafRuleGroups extends SimWafSets {
  /**
   * Where the client addresses a test uses are.
   *
   * The simulator's own accessor. A rule on a country, a region or a network
   * reads what is declared here, since no location database is carried.
   */
  clientOrigins(): SimWafClientOrigins {
    return this.commands.clientOrigins;
  }

  /**
   * Find a rule group by its ARN.
   */
  findRuleGroupByArn(ruleGroupArn: string): SimWafRuleGroup | undefined {
    return this.commands.ruleGroups.findByArn(ruleGroupArn);
  }

  /**
   * Handle a CreateRuleGroup Command from the SDK.
   */
  async createRuleGroup(
    command: simWafCommands.SimCreateRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimCreateRuleGroupCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.ruleGroupCommands.createRuleGroup(command, options);
  }

  /**
   * Handle a GetRuleGroup Command from the SDK.
   */
  async getRuleGroup(
    command: simWafCommands.SimGetRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimGetRuleGroupCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.ruleGroupCommands.getRuleGroup(command, options);
  }

  /**
   * Handle an UpdateRuleGroup Command from the SDK.
   */
  async updateRuleGroup(
    command: simWafCommands.SimUpdateRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimUpdateRuleGroupCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.ruleGroupCommands.updateRuleGroup(command, options);
  }

  /**
   * Handle a ListRuleGroups Command from the SDK.
   */
  async listRuleGroups(
    command: simWafCommands.SimListRuleGroupsCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimListRuleGroupsCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.ruleGroupCommands.listRuleGroups(command, options);
  }

  /**
   * Handle a DeleteRuleGroup Command from the SDK.
   */
  async deleteRuleGroup(
    command: simWafCommands.SimDeleteRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimDeleteRuleGroupCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.ruleGroupCommands.deleteRuleGroup(command, options);
  }

  /**
   * Handle a GetRateBasedStatementManagedKeys Command from the SDK.
   */
  async getRateBasedStatementManagedKeys(
    command: simWafCommands.SimGetRateBasedStatementManagedKeysCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimGetRateBasedStatementManagedKeysCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.rateCommands.getRateBasedStatementManagedKeys(
      command,
      options,
    );
  }

  /**
   * Handle a ListTagsForResource Command from the SDK.
   */
  async listTagsForResource(
    command: simWafCommands.SimWafListTagsForResourceCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimWafListTagsForResourceCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.tagCommands.listTagsForResource(command, options);
  }

  /**
   * Handle a TagResource Command from the SDK.
   */
  async tagResource(
    command: simWafCommands.SimWafTagResourceCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimWafTagResourceCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.tagCommands.tagResource(command, options);
  }

  /**
   * Handle an UntagResource Command from the SDK.
   */
  async untagResource(
    command: simWafCommands.SimWafUntagResourceCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimWafUntagResourceCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.tagCommands.untagResource(command, options);
  }
}

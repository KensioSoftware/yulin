import { isIPv4 } from "node:net";

import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import {
  SimWafNonexistentItemException,
  SimWafUnsupportedAggregateKeyTypeException,
} from "../../error/sim-wafv2.error.js";
import type { SimWafResourceStore } from "../../resource/sim-waf-resource-store.js";
import type { SimWafRule } from "../../web-acl/sim-waf-rule.js";
import type { SimWafWebAcl } from "../../web-acl/sim-waf-web-acl.js";
import type { SimWafAuthorizer } from "../authorize/sim-wafv2-authorizer.js";
import type { SimWafRequestOptions } from "../sim-wafv2-request-options.js";
import { requireSimWafResource } from "../sim-wafv2-resource-lookup.js";
import type {
  SimGetRateBasedStatementManagedKeysCommand,
  SimGetRateBasedStatementManagedKeysCommandOutput,
} from "./rate.command.js";

interface SimWafRateCommandsProperties {
  readonly webAcls: SimWafResourceStore<SimWafWebAcl>;
  readonly authorizer: SimWafAuthorizer;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The command that reports what a rate-based rule is limiting.
 */
export class SimWafRateCommands {
  readonly #properties: SimWafRateCommandsProperties;

  constructor(properties: SimWafRateCommandsProperties) {
    this.#properties = properties;
  }

  /**
   * List the addresses a rate-based rule is limiting now, each as a CIDR
   * range of one address. An IP set takes its addresses in the same form.
   *
   * A rule inside a rule group is named along with the web ACL's rule that
   * runs the group, since the group counts separately in each web ACL.
   */
  getRateBasedStatementManagedKeys(
    command: SimGetRateBasedStatementManagedKeysCommand,
    options?: SimWafRequestOptions,
  ): SimGetRateBasedStatementManagedKeysCommandOutput {
    const { input } = command;
    const webAcl = requireSimWafResource({
      store: this.#properties.webAcls,
      input: {
        Name: input.WebACLName,
        Scope: input.Scope,
        Id: input.WebACLId,
      },
      kind: "webacl",
      action: "wafv2:GetRateBasedStatementManagedKeys",
      authorizer: this.#properties.authorizer,
      accountRegionScope: this.#properties.accountRegionScope,
      caller: options?.caller,
    });
    const rules =
      input.RuleGroupRuleName === undefined
        ? webAcl.rules
        : requiredRule(webAcl.rules, input.RuleGroupRuleName).groupRules();
    const addresses = requiredRule(rules, input.RuleName).limitedAddresses();

    if (addresses === undefined) {
      throw new SimWafUnsupportedAggregateKeyTypeException(
        `The rule that you've named doesn't aggregate solely on the IP ` +
          `address or solely on the forwarded IP address: ` +
          `${String(input.RuleName)}.`,
      );
    }

    return {
      $metadata: {},
      ManagedKeysIPV4: {
        IPAddressVersion: "IPV4",
        Addresses: addresses
          .filter((address) => isIPv4(address))
          .map((address) => `${address}/32`),
      },
      ManagedKeysIPV6: {
        IPAddressVersion: "IPV6",
        Addresses: addresses
          .filter((address) => !isIPv4(address))
          .map((address) => `${address}/128`),
      },
    };
  }
}

function requiredRule(
  rules: readonly SimWafRule[],
  name: string | undefined,
): SimWafRule {
  const rule = rules.find((candidate) => candidate.name === name);

  if (rule === undefined) {
    throw new SimWafNonexistentItemException(
      `AWS WAF couldn't perform the operation because your resource doesn't ` +
        `exist: the rule ${String(name)}.`,
    );
  }

  return rule;
}

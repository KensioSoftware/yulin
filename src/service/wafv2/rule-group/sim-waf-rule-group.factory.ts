import { faker } from "@faker-js/faker/locale/en";
import { DynamicFactory } from "@kensio/part-factory";

import type { SimCreateRuleGroupCommandInput } from "../command/rule-group/rule-group.command.js";
import { simWafVisibilityConfig } from "../web-acl/sim-waf-rule.factory.js";

/**
 * Makes minimally valid CreateRuleGroup inputs, holding no rules.
 */
export const simWafCreateRuleGroupFactory =
  new DynamicFactory<SimCreateRuleGroupCommandInput>(() => ({
    Name: `group-${faker.string.alphanumeric(8)}`,
    Scope: "REGIONAL",
    Capacity: 50,
    VisibilityConfig: simWafVisibilityConfig,
  }));

import { invalidSimWafRule } from "../statement/sim-waf-rule-refusals.js";
import { simWafNamesRuleGroup } from "../statement/sim-waf-statement.js";
import {
  SimWafResource,
  type SimWafResourceProperties,
} from "../resource/sim-waf-resource.js";
import { simWafHoldsAsBefore } from "../resource/sim-waf-references.js";
import type { SimWafScope } from "../scope/sim-waf-scope.js";
import type { SimWafUnsimulatedPart } from "../resource/sim-waf-unsimulated-part.js";
import type { SimWafRule } from "../web-acl/sim-waf-rule.js";
import type { SimWafWebAclRuleScope } from "../web-acl/sim-waf-rule.type.js";
import {
  compileSimWafRules,
  unsimulatedSimWafRules,
} from "../web-acl/sim-waf-rules.js";
import type { SimWafRuleGroupConfiguration } from "./sim-waf-rule-group.type.js";

interface SimWafRuleGroupProperties
  extends SimWafResourceProperties, SimWafWebAclRuleScope {
  /** Whether a rule naming a resource that is not here is held. */
  readonly holdsMissingReferences?: boolean | undefined;
  readonly capacity: number;
  readonly configuration: SimWafRuleGroupConfiguration;
}

/**
 * One rule group of the reader's own, which any number of web ACLs can run.
 *
 * The group decides nothing by itself. Each rule naming it compiles the rules
 * again, because AWS counts a rate limit separately for every web ACL the
 * group is used in.
 */
export class SimWafRuleGroup extends SimWafResource {
  /**
   * What the group was created to cost at most. AWS charges a web ACL this
   * much for the group and never lets it change.
   */
  public readonly capacity: number;

  /** The prefix every label a rule of this group adds is qualified by. */
  public readonly labelNamespace: string;

  readonly #scope: SimWafWebAclRuleScope & { readonly scope: SimWafScope };

  #configuration: SimWafRuleGroupConfiguration;
  #rules: readonly SimWafRule[];

  constructor(properties: SimWafRuleGroupProperties) {
    super("rulegroup", properties);

    this.#scope = properties;
    this.capacity = properties.capacity;
    this.labelNamespace =
      `awswaf:${properties.accountRegionScope.accountId}:rulegroup:` +
      `${properties.name}:`;
    this.#configuration = properties.configuration;
    this.#rules = this.compile(
      properties.configuration,
      () => properties.holdsMissingReferences === true,
    );
  }

  /**
   * What this rule group was last written with, as the API reports it.
   */
  get configuration(): SimWafRuleGroupConfiguration {
    return this.#configuration;
  }

  /**
   * The rules of this group that claim no request.
   */
  override get unsimulated(): readonly SimWafUnsimulatedPart[] {
    return [...unsimulatedSimWafRules(this.#rules), ...super.unsimulated];
  }

  /**
   * The names of the rules this group holds.
   */
  ruleNames(): ReadonlySet<string> {
    return new Set(this.#rules.map((rule) => rule.name));
  }

  /**
   * Compile this group's rules for one web ACL to run. The group has accepted
   * them, and a rule it holds stays held.
   */
  compiledRules(): readonly SimWafRule[] {
    return this.compile(this.#configuration, () => true);
  }

  /**
   * Write a new configuration over this one.
   *
   * Every web ACL using the group runs the new rules from the next request.
   */
  reconfigure(
    configuration: SimWafRuleGroupConfiguration,
    lockToken: string | undefined,
  ): void {
    const rules = this.compile(
      configuration,
      simWafHoldsAsBefore(this.#configuration.rules),
    );

    this.takeLock(lockToken);
    this.replaceDescription(configuration.description);
    this.#configuration = configuration;
    this.#rules = rules;
  }

  private compile(
    configuration: SimWafRuleGroupConfiguration,
    holdsMissingReference: (arn: string) => boolean,
  ): readonly SimWafRule[] {
    const rules = configuration.rules ?? [];

    for (const rule of rules) {
      if (
        rule.Statement !== undefined &&
        simWafNamesRuleGroup(rule.Statement)
      ) {
        invalidSimWafRule(
          String(rule.Name),
          "A rule group cannot hold a rule that names another rule group",
        );
      }
    }

    return compileSimWafRules(rules, {
      ...this.#scope,
      holdsMissingReference,
      labelNamespace: this.labelNamespace,
      customResponseBodies: configuration.customResponseBodies ?? {},
    });
  }
}

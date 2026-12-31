import {
  simWafDecision,
  type SimWafDecision,
} from "../evaluate/sim-waf-decision.js";
import type { SimWafInspectedRequest } from "../evaluate/sim-waf-inspected-request.js";
import { simWafEvaluateRules } from "../evaluate/sim-waf-evaluate-rules.js";
import { unsimulatedSimWafWebAclMembers } from "../command/web-acl/sim-wafv2-unsimulated-web-acl-input.js";
import {
  SimWafResource,
  type SimWafResourceProperties,
} from "../resource/sim-waf-resource.js";
import { simWafHoldsAsBefore } from "../resource/sim-waf-references.js";
import type { SimWafScope } from "../scope/sim-waf-scope.js";
import type { SimWafUnsimulatedPart } from "../resource/sim-waf-unsimulated-part.js";
import type { SimWafAction } from "./sim-waf-action.js";
import { SimWafBodyInspectionLimits } from "./sim-waf-association-config.js";
import type { SimWafRule } from "./sim-waf-rule.js";
import type { SimWafWebAclRuleScope } from "./sim-waf-rule.type.js";
import { compileSimWafRules, unsimulatedSimWafRules } from "./sim-waf-rules.js";
import { simWafRulesCapacity } from "./sim-waf-web-acl-capacity.js";
import {
  readSimWafDefaultAction,
  type SimWafWebAclConfiguration,
} from "./sim-waf-web-acl-configuration.js";

interface SimWafWebAclProperties
  extends SimWafResourceProperties, SimWafWebAclRuleScope {
  /** Whether a rule naming a resource that is not here is held. */
  readonly holdsMissingReferences?: boolean | undefined;
  readonly configuration: SimWafWebAclConfiguration;
}

/**
 * One web ACL: an ordered list of rules and what to do with a request none of
 * them claims.
 *
 * Evaluating is the whole of what a web ACL is for, and it happens in
 * ascending rule priority. The first rule that matches and carries a
 * terminating action decides the request; a `Count` action records the match
 * and lets the next rule have a look. A request no rule terminates gets the
 * default action.
 */
export class SimWafWebAcl extends SimWafResource {
  /**
   * The prefix every label a rule of this web ACL adds is qualified by.
   *
   * AWS writes it `awswaf:<account ID>:webacl:<web ACL name>:`. A
   * `LabelMatchStatement` in the same web ACL can leave it out.
   */
  public readonly labelNamespace: string;

  readonly #scope: SimWafWebAclRuleScope & { readonly scope: SimWafScope };

  #configuration: SimWafWebAclConfiguration;
  #defaultAction: SimWafAction;
  #rules: readonly SimWafRule[];
  #capacity: number;
  #bodyInspectionLimits: SimWafBodyInspectionLimits;

  constructor(properties: SimWafWebAclProperties) {
    super("webacl", properties);

    this.#scope = properties;
    this.#configuration = properties.configuration;
    this.labelNamespace =
      `awswaf:${properties.accountRegionScope.accountId}:webacl:` +
      `${properties.name}:`;
    this.#defaultAction = readSimWafDefaultAction(properties.configuration);
    this.#rules = this.compile(
      properties.configuration,
      () => properties.holdsMissingReferences === true,
    );
    this.#capacity = this.capacityOf(properties.configuration);
    this.#bodyInspectionLimits = SimWafBodyInspectionLimits.read(
      properties.configuration.associationConfig,
    );
  }

  /**
   * What this web ACL's rules add up to in capacity units.
   */
  get capacity(): number {
    return this.#capacity;
  }

  /**
   * What this web ACL was written with and the simulation does not act on.
   *
   * A rule listed here claims no request, a member is held and does nothing,
   * and a body inspection limit applies to no request. `GetWebACL` returns
   * every one of them as written.
   */
  override get unsimulated(): readonly SimWafUnsimulatedPart[] {
    return [
      ...unsimulatedSimWafRules(this.#rules),
      ...unsimulatedSimWafWebAclMembers(this.#configuration.heldMembers ?? {}),
      ...this.#bodyInspectionLimits.unsimulated,
      ...super.unsimulated,
    ];
  }

  /**
   * What this web ACL was last written with, as the API reports it.
   */
  get configuration(): SimWafWebAclConfiguration {
    return this.#configuration;
  }

  /**
   * Write a new configuration over this one.
   *
   * The rules are compiled before anything is replaced, so a web ACL that
   * refuses an update keeps the rules it had rather than being left with none.
   * The tags stay as they were created, since UpdateWebACL takes none.
   */
  reconfigure(
    configuration: SimWafWebAclConfiguration,
    lockToken: string | undefined,
  ): void {
    const defaultAction = readSimWafDefaultAction(configuration);
    const rules = this.compile(
      configuration,
      simWafHoldsAsBefore(this.#configuration.rules),
    );
    const bodyInspectionLimits = SimWafBodyInspectionLimits.read(
      configuration.associationConfig,
    );

    this.takeLock(lockToken);
    this.replaceDescription(configuration.description);
    this.#configuration = configuration;
    this.#defaultAction = defaultAction;
    this.#rules = rules;
    this.#capacity = this.capacityOf(configuration);
    this.#bodyInspectionLimits = bodyInspectionLimits;
  }

  /**
   * The rules of this web ACL, in the order they are evaluated.
   */
  get rules(): readonly SimWafRule[] {
    return this.#rules;
  }

  /**
   * How many bytes of a request body this web ACL reads in front of one
   * resource type.
   *
   * `AssociationConfig` raises it per resource type, and a web ACL written
   * without one reads the 16 KB default everything it protects has.
   */
  bodyInspectionLimitBytes(resourceType: string | undefined): number {
    return this.#bodyInspectionLimits.bytesFor(resourceType);
  }

  /**
   * Decide what happens to one request.
   */
  evaluate(request: SimWafInspectedRequest): SimWafDecision {
    const outcome = simWafEvaluateRules(this.#rules, request);
    const defaultAction = this.#defaultAction.resolvedFor(request);

    return simWafDecision({
      ...outcome,
      action: outcome.action ?? defaultAction,
      insertedHeaders:
        outcome.action === undefined
          ? [...outcome.insertedHeaders, ...defaultAction.insertHeaders]
          : outcome.insertedHeaders,
      webAclName: this.name,
      webAclArn: this.arn,
      labels: request.labels.all(),
    });
  }

  private compile(
    configuration: SimWafWebAclConfiguration,
    holdsMissingReference: (arn: string) => boolean,
  ): readonly SimWafRule[] {
    return compileSimWafRules(configuration.rules, {
      ...this.#scope,
      holdsMissingReference,
      labelNamespace: this.labelNamespace,
      customResponseBodies: configuration.customResponseBodies ?? {},
    });
  }

  private capacityOf(configuration: SimWafWebAclConfiguration): number {
    return simWafRulesCapacity(configuration.rules, this.#scope.ruleGroups);
  }
}

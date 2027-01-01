import type { SimSdkCommandRouter } from "../../sdk/router/sim-sdk-command-router.type.js";
import type { SimWafProtection } from "./association/sim-waf-protection.js";
import type * as simWafCommands from "./command/sim-wafv2-command.types.js";
import type { SimWafRequestOptions } from "./command/sim-wafv2-request-options.js";
import { SimWafNonexistentItemException } from "./error/sim-wafv2.error.js";
import type { SimWafDecision } from "./evaluate/sim-waf-decision.js";
import type { SimWafEvaluationRequest } from "./evaluate/sim-waf-evaluation-request.js";
import { simWafInspectedRequest } from "./evaluate/sim-waf-inspected-request.js";
import type { SimWafIpSet } from "./ip-set/sim-waf-ip-set.js";
import type { SimWafManagedRules } from "./managed/sim-waf-managed-rules.js";
import type { SimWafRegexPatternSet } from "./regex-pattern-set/sim-waf-regex-pattern-set.js";
import type { SimWafScope } from "./scope/sim-waf-scope.js";
import type { SimWafUnsimulatedPart } from "./resource/sim-waf-unsimulated-part.js";
import { SimWafSdkCommandRouter } from "./sdk/sim-wafv2-sdk-command-router.js";
import {
  SimWafCommands,
  type SimWafV2Properties,
} from "./sim-wafv2-commands.js";
import { SimWafCfnResourceFactory } from "./cfn/sim-waf-cfn-resource-factory.js";
import { SimWafRuleGroups } from "./sim-wafv2-rule-groups.js";
import type { SimWafWebAcl } from "./web-acl/sim-waf-web-acl.js";

export type { SimWafEvaluationRequest } from "./evaluate/sim-waf-evaluation-request.js";

/**
 * Simulated AWS WAFv2. Handles SDK commands. Emulates AWS behaviour and state.
 *
 * A web ACL is a list of rules and a decision about the requests none of them
 * claims, and `evaluateRequest` is what that adds up to. `AssociateWebACL`
 * puts one in front of an API Gateway REST API stage or a Cognito user pool,
 * and the stage or the pool's hosted domain then asks for that decision itself
 * on every request it serves.
 *
 * Resources are scoped to an Account and Region, and within that to
 * `CLOUDFRONT` or `REGIONAL`. The two scopes are separate namespaces rather
 * than a label, and `CLOUDFRONT` lives in `us-east-1` because CloudFront is
 * global and its web ACLs are held there.
 */
export class SimWafV2 extends SimWafRuleGroups {
  readonly #sdkRouter = new SimWafSdkCommandRouter(this);
  readonly #cfnFactory = new SimWafCfnResourceFactory({ wafV2: this });

  constructor(properties: SimWafV2Properties = {}) {
    super(new SimWafCommands(properties));
  }

  /**
   * The web ACLs this WAFv2 has in front of things, as a fronting service sees
   * them.
   *
   * The simulator's own accessor rather than a WAFv2 operation. It is how a
   * simulated API Gateway reaches the web ACL protecting a stage it is about
   * to serve, and how a simulated Cognito reaches the one protecting a pool's
   * hosted domain. It is also how each lets go of one when the resource is
   * deleted.
   */
  protection(): SimWafProtection {
    return this.commands.associations;
  }

  /**
   * Every web ACL in one scope, in the order they were created.
   *
   * The simulator's own accessor, for tests inspecting web ACL state without
   * going through a Command and its authorization.
   */
  allWebAcls(scope: SimWafScope): readonly SimWafWebAcl[] {
    return this.commands.webAcls.all(scope);
  }

  /**
   * Find a web ACL by its ARN.
   *
   * This is how a fronting service reaches the web ACL it was associated with,
   * since an association carries the ARN and nothing else.
   */
  findWebAclByArn(webAclArn: string): SimWafWebAcl | undefined {
    return this.commands.webAcls.findByArn(webAclArn);
  }

  /**
   * Find an IP set by its ARN.
   *
   * The simulator's own accessor, and what the CloudFormation layer reaches
   * for once CreateIPSet has reported the ARN of the set it made.
   */
  findIpSetByArn(ipSetArn: string): SimWafIpSet | undefined {
    return this.commands.ipSets.findByArn(ipSetArn);
  }

  /**
   * Find a regex pattern set by its ARN.
   *
   * The simulator's own accessor, and what a rule naming a pattern set is
   * compiled against, since a reference carries the ARN and nothing else.
   */
  findRegexPatternSetByArn(
    regexPatternSetArn: string,
  ): SimWafRegexPatternSet | undefined {
    return this.commands.regexPatternSets.findByArn(regexPatternSetArn);
  }

  /**
   * What a web ACL holds and this simulation does not act on, each part with
   * its reason: a rule that claims no request (`Rules.<rule name>`), a member
   * such as `CaptchaConfig`, a body inspection limit, and an
   * association nothing is evaluated through (`Association.<resource ARN>`).
   */
  unsimulatedParts(webAclArn: string): readonly SimWafUnsimulatedPart[] {
    const webAcl = this.requireWebAcl(webAclArn);

    return [
      ...webAcl.unsimulated,
      ...this.commands.associations.unsimulatedFor(webAcl),
    ];
  }

  /**
   * Evaluate one HTTP request against a web ACL's rules.
   *
   * Rules run in ascending priority, the first terminating match decides, and
   * a request no rule terminates gets the web ACL's default action. This is
   * the simulator's own entry point rather than a WAFv2 operation: on AWS the
   * evaluation happens because the request reached something the web ACL is in
   * front of.
   */
  evaluateRequest(evaluation: SimWafEvaluationRequest): SimWafDecision {
    const webAcl = this.requireWebAcl(evaluation.webAclArn);
    const limitBytes = webAcl.bodyInspectionLimitBytes(evaluation.resourceType);
    const { request, body, sourceIp } = evaluation;

    return webAcl.evaluate(
      simWafInspectedRequest(request, body, limitBytes, sourceIp),
    );
  }

  /**
   * What the AWS managed rule groups do here, and what a test declares of
   * them.
   *
   * `onRequest` says which rules claim a request, for the ones that detect
   * nothing here, and `rules()` reports what is covered of each.
   */
  managedRules(): SimWafManagedRules {
    return this.commands.managedRules;
  }

  /**
   * Handle a CreateWebACL Command from the SDK.
   */
  async createWebAcl(
    command: simWafCommands.SimCreateWebAclCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimCreateWebAclCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.webAclCommands.createWebAcl(command, options);
  }

  /**
   * Handle a GetWebACL Command from the SDK.
   */
  async getWebAcl(
    command: simWafCommands.SimGetWebAclCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimGetWebAclCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.webAclCommands.getWebAcl(command, options);
  }

  /**
   * Handle an UpdateWebACL Command from the SDK.
   */
  async updateWebAcl(
    command: simWafCommands.SimUpdateWebAclCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimUpdateWebAclCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.webAclCommands.updateWebAcl(command, options);
  }

  /**
   * Handle a ListWebACLs Command from the SDK.
   */
  async listWebAcls(
    command: simWafCommands.SimListWebAclsCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimListWebAclsCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.webAclCommands.listWebAcls(command, options);
  }

  /**
   * Handle a DeleteWebACL Command from the SDK.
   */
  async deleteWebAcl(
    command: simWafCommands.SimDeleteWebAclCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimDeleteWebAclCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.webAclCommands.deleteWebAcl(command, options);
  }

  /**
   * Handle a DescribeManagedRuleGroup Command from the SDK.
   */
  async describeManagedRuleGroup(
    command: simWafCommands.SimDescribeManagedRuleGroupCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimDescribeManagedRuleGroupCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.managedRuleGroupCommands.describeManagedRuleGroup(
      command,
      options,
    );
  }

  /**
   * Handle an AssociateWebACL Command from the SDK.
   */
  async associateWebAcl(
    command: simWafCommands.SimAssociateWebAclCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimAssociateWebAclCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.associationCommands.associateWebAcl(command, options);
  }

  /**
   * Handle a DisassociateWebACL Command from the SDK.
   */
  async disassociateWebAcl(
    command: simWafCommands.SimDisassociateWebAclCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimDisassociateWebAclCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.associationCommands.disassociateWebAcl(
      command,
      options,
    );
  }

  /**
   * Handle a GetWebACLForResource Command from the SDK.
   */
  async getWebAclForResource(
    command: simWafCommands.SimGetWebAclForResourceCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimGetWebAclForResourceCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.associationCommands.getWebAclForResource(
      command,
      options,
    );
  }

  /**
   * Handle a ListResourcesForWebACL Command from the SDK.
   */
  async listResourcesForWebAcl(
    command: simWafCommands.SimListResourcesForWebAclCommand,
    options?: SimWafRequestOptions,
  ): Promise<simWafCommands.SimListResourcesForWebAclCommandOutput> {
    await this.commands.background.sequence();
    return this.commands.associationCommands.listResourcesForWebAcl(
      command,
      options,
    );
  }

  /**
   * Get the CloudFormation Resource factory for AWS::WAFv2::* Resources.
   */
  cfnResourceFactory(): SimWafCfnResourceFactory {
    return this.#cfnFactory;
  }

  /**
   * Get this service's SDK Command router for SDK client interception.
   */
  sdkCommandRouter(): SimSdkCommandRouter {
    return this.#sdkRouter;
  }

  /**
   * Find a web ACL by its ARN, refusing one that is not here.
   */
  private requireWebAcl(webAclArn: string): SimWafWebAcl {
    const webAcl = this.findWebAclByArn(webAclArn);

    if (webAcl === undefined) {
      throw new SimWafNonexistentItemException(
        `AWS WAF couldn't perform the operation because your resource ` +
          `doesn't exist: web ACL ${webAclArn}.`,
      );
    }

    return webAcl;
  }
}

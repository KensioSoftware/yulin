import type { SimIamPermissionGrant } from "../../../iam/policy/sim-iam-policy-permission.js";
import { SimSnsInvalidParameterException } from "../../error/sim-sns.error.js";
import type { SimSnsAddPermissionCommandInput } from "./permission.command.js";

const accountIdPattern = /^\d{12}$/;

/**
 * The actions a topic policy can grant.
 */
const grantableActions: ReadonlySet<string> = new Set([
  "AddPermission",
  "DeleteTopic",
  "GetDataProtectionPolicy",
  "GetTopicAttributes",
  "ListSubscriptionsByTopic",
  "ListTagsForResource",
  "Publish",
  "PutDataProtectionPolicy",
  "Receive",
  "RemovePermission",
  "SetTopicAttributes",
  "Subscribe",
]);

function invalid(reason: string): Error {
  return new SimSnsInvalidParameterException(`Invalid parameter: ${reason}`);
}

function required(
  name: string,
  values: readonly string[] | undefined,
): readonly string[] {
  if (values === undefined || values.length === 0) {
    throw invalid(`${name} is required`);
  }

  return values;
}

/**
 * The label a permission is added and removed by.
 */
export function simSnsPermissionLabel(label: string | undefined): string {
  if (label === undefined || label === "") {
    throw invalid("Label is required");
  }

  return label;
}

/**
 * The Accounts a permission is granted to.
 */
function simSnsPermissionAccounts(
  input: SimSnsAddPermissionCommandInput,
): readonly string[] {
  const ids = required("AWSAccountId", input.AWSAccountId);

  for (const id of ids) {
    if (!accountIdPattern.test(id)) {
      throw invalid(`AWSAccountId Reason: ${id} is not an Account id`);
    }
  }

  return ids;
}

/**
 * The IAM actions a permission grants, in the form SNS writes them into the
 * topic policy.
 */
function simSnsPermissionActions(
  input: SimSnsAddPermissionCommandInput,
): readonly string[] {
  const actions = required("ActionName", input.ActionName);

  for (const action of actions) {
    if (!grantableActions.has(action)) {
      throw invalid(
        `Policy statement action out of service scope! ${action} is not an ` +
          `action a topic policy can grant`,
      );
    }
  }

  return actions.map((action) => `SNS:${action}`);
}

/**
 * What an AddPermission request grants on a topic.
 */
export function simSnsPermissionGrant(
  topicArn: string,
  input: SimSnsAddPermissionCommandInput,
): SimIamPermissionGrant {
  return {
    label: simSnsPermissionLabel(input.Label),
    accountIds: simSnsPermissionAccounts(input),
    actions: simSnsPermissionActions(input),
    resource: topicArn,
  };
}

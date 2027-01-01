import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import {
  simIamRequestTagConditions,
  type SimIamConditions,
} from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimEcsTag } from "../../task-definition/sim-ecs-task-definition-parts.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";
import type { SimEcsAuthorizer } from "./sim-ecs-authorizer.js";

/**
 * One request that creates something, and the tags it puts on it.
 */
interface SimEcsTaggedCreate {
  /** The operation, such as `CreateCluster`. */
  readonly operation: string;

  /** What the operation is authorized against. */
  readonly resource: string;

  /** The ARN the created resource is about to have. */
  readonly createdArn: string;

  readonly tags: readonly SimEcsTag[] | undefined;

  /** Condition values the operation has besides its tags. */
  readonly conditions?: SimIamConditions | undefined;
}

/**
 * Ensure the caller may create a resource with the tags its request carries.
 *
 * The create action sees the tags as `aws:RequestTag/<key>` and `aws:TagKeys`.
 * A request carrying at least one tag needs `ecs:TagResource` as well, on the
 * ARN the resource is about to have, with the create action's name as
 * `ecs:CreateAction`. That is how ECS's own tagging authorization example
 * scopes tagging to creation.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/supported-iam-actions-tagging.html
 */
export function simEcsAuthorizeTaggedCreate(
  authorizer: SimEcsAuthorizer,
  create: SimEcsTaggedCreate,
  options?: SimEcsRequestOptions,
): SimAwsResolvedCaller {
  const { operation, tags } = create;
  const conditions = {
    ...create.conditions,
    ...simIamRequestTagConditions(
      tags?.map((tag) => ({ Key: tag.key, Value: tag.value })),
    ),
  };
  const caller = authorizer.authorizeResource(
    `ecs:${operation}`,
    create.resource,
    options,
    conditions,
  );

  if (tags !== undefined && tags.length > 0) {
    authorizer.authorizeResource(
      "ecs:TagResource",
      create.createdArn,
      options,
      {
        ...conditions,
        "ecs:CreateAction": operation,
      },
    );
  }

  return caller;
}

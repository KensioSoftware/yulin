import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import {
  SimIamPassRoleAuthorizer,
  simIamPassRoleDenialMessage,
} from "../../../iam/authorize/pass-role/sim-iam-pass-role-authorizer.js";
import type { SimIamInterServiceAuthZ } from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import { SimIamCallerIdentifier } from "../../../iam/error/sim-iam-caller-identifier.js";
import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import { SimEcsAccessDeniedException } from "../../error/sim-ecs.error.js";
import { simEcsTasksServicePrincipal } from "../../sim-ecs-service-principal.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";

/**
 * The resource an ECS action with no resource type authorizes against.
 *
 * Real ECS gives the task definition operations no resource type, because a
 * task definition is not something an ECS policy can name. The same goes for
 * `CreateCluster` and `ListClusters`. A policy allowing any of them has to use
 * a resource of `*`, and one naming a cluster ARN allows none of them, here as
 * on AWS.
 */
const noResource = "*";

/**
 * The condition key naming the cluster a task or service operation is in.
 */
export const simEcsClusterCondition = "ecs:cluster";

/**
 * One action on something held in a cluster.
 */
interface SimEcsActionInCluster {
  readonly action: string;

  /** The task or service, or nothing where the action has no resource type. */
  readonly resource?: string | undefined;

  readonly clusterArn: string;
}

interface SimEcsAuthorizerProperties {
  readonly iam: SimIamInterServiceAuthZ;
}

/**
 * Applies simulated IAM authorization to ECS requests.
 *
 * ECS splits its operations by the resource type each action takes.
 * `DescribeClusters` and `DeleteCluster` take a cluster, `RunTask` takes the
 * task definition it runs, `DescribeTasks` and `StopTask` take the task, and
 * the service operations take the service.
 * The operations that read or write a task definition, along with
 * `CreateCluster`, `ListClusters` and `ListTasks`, have no resource type at
 * all, so they authorize against `*`.
 *
 * A denial is reported as ECS's own AccessDeniedException rather than the
 * shared IAM error, because that is the error a real ECS caller would have to
 * handle.
 *
 * A registration, a `RunTask` or a service naming a `taskRoleArn` or an
 * `executionRoleArn` hands ECS Roles it runs the task as later. Each one is
 * authorized as `iam:PassRole` against the Role itself.
 */
export class SimEcsAuthorizer {
  private readonly iam: SimIamInterServiceAuthZ;
  private readonly callerIdentifier = new SimIamCallerIdentifier();
  private readonly passRole: SimIamPassRoleAuthorizer;

  constructor(properties: SimEcsAuthorizerProperties) {
    this.iam = properties.iam;
    this.passRole = new SimIamPassRoleAuthorizer({
      iam: properties.iam,
      passedToService: simEcsTasksServicePrincipal,
      denied: (denial): Error =>
        new SimEcsAccessDeniedException(simIamPassRoleDenialMessage(denial)),
    });
  }

  /**
   * Ensure the caller may hand ECS every Role a task definition names.
   *
   * Both Roles are optional on a registration, and one left out passes
   * nothing.
   */
  authorizePassRole(
    roleArns: readonly (string | undefined)[],
    options?: SimEcsRequestOptions,
  ): void {
    this.passRole.authorizeAll(roleArns, options?.caller);
  }

  /**
   * Ensure the caller may perform an action on a cluster, named by its ARN.
   *
   * The cluster need not exist. Authorization comes first either way, so an
   * unauthorized caller cannot learn from the error whether a cluster is
   * there.
   */
  authorizeCluster(
    action: string,
    clusterArn: string,
    options?: SimEcsRequestOptions,
  ): SimAwsResolvedCaller {
    return this.authorizeResource(action, clusterArn, options);
  }

  /**
   * Ensure the caller may perform an action on something in a cluster.
   *
   * A policy sees the cluster as `ecs:cluster`. A task or service named by its
   * ARN need not exist, as the cluster need not for a cluster action.
   * `CreateService` authorizes against the ARN the service is about to have.
   */
  authorizeInCluster(
    { action, resource = noResource, clusterArn }: SimEcsActionInCluster,
    options?: SimEcsRequestOptions,
  ): SimAwsResolvedCaller {
    return this.authorizeResource(action, resource, options, {
      [simEcsClusterCondition]: clusterArn,
    });
  }

  /**
   * Ensure the caller may perform an action that names no ECS resource.
   */
  authorizeAnyResource(
    action: string,
    options?: SimEcsRequestOptions,
  ): SimAwsResolvedCaller {
    return this.authorizeResource(action, noResource, options);
  }

  /**
   * Ensure the caller may perform an action on the resource given, with the
   * condition values given.
   */
  authorizeResource(
    action: string,
    resource: string,
    options: SimEcsRequestOptions | undefined,
    conditionContext?: SimIamConditions,
  ): SimAwsResolvedCaller {
    const decision = this.iam.authorize({
      action,
      resource,
      caller: options?.caller,
      conditionContext,
    });

    if (decision.isDenied) {
      const identifier = this.callerIdentifier.format(
        decision.caller.principal,
      );

      throw new SimEcsAccessDeniedException(
        `User: ${identifier} is not authorized to perform: ${action} on ` +
          `resource: ${resource}`,
      );
    }

    return decision.caller;
  }
}

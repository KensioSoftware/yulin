import type { SimArn } from "../../aws/arn.js";
import type { SimEcsLaunchSettings } from "../launch/sim-ecs-launch-settings.js";
import type { SimEcsLaunchSettingsType } from "../launch/sim-ecs-launch-settings.type.js";
import type { SimEcsTagInclude } from "../tag/sim-ecs-tag-include.js";
import { SimEcsTags } from "../tag/sim-ecs-tags.js";
import type { SimEcsTag } from "../task-definition/sim-ecs-task-definition-parts.js";
import { SimEcsServiceDeploymentRecord } from "./run/sim-ecs-service-deployment-record.js";
import type { SimEcsServiceRegistration } from "./load-balancer/sim-ecs-service-registration.js";
import type {
  SimEcsServiceDetail,
  SimEcsServiceLoadBalancer,
  SimEcsServiceStatus,
} from "./sim-ecs-service-detail.js";
import {
  SimEcsServiceIdentity,
  type SimEcsServiceIdentityProperties,
} from "./sim-ecs-service-identity.js";
import type {
  SimEcsServiceTagging,
  SimEcsServiceTaggingType,
} from "./sim-ecs-service-tagging.js";
import { SimEcsServiceTaskSet } from "./sim-ecs-service-task-set.js";

interface SimEcsServiceProperties extends SimEcsServiceIdentityProperties {
  readonly taskDefinitionArn: SimArn;
  readonly desiredCount: number;
  readonly launch: SimEcsLaunchSettings;
  readonly tagging: SimEcsServiceTagging;
  readonly tags?: readonly SimEcsTag[] | undefined;
}

/**
 * What an update may change about how a service launches and tags its tasks.
 */
export interface SimEcsServiceSettingsChanges
  extends SimEcsLaunchSettingsType, SimEcsServiceTaggingType {}

/**
 * The scheduling strategy every simulated service runs under.
 *
 * `DAEMON` means one task per container instance, and there are no instances
 * here to have one each, so a request asking for it is refused rather than run
 * as a replica service under another name.
 */
export const simEcsReplicaSchedulingStrategy = "REPLICA";

/**
 * One simulated ECS service.
 *
 * A service is a desired count of tasks from a task definition, kept running in
 * a cluster. The count is state rather than concurrency: Yulin runs in one
 * Node.js process and there are no containers to copy, so a desired count of
 * three means three simulated tasks reported as running, while the handler
 * bound to a container is called once per request or per poll.
 *
 * What the service is and what it is being kept at are kept apart, in its
 * identity and here, because only the second of them ever changes. The tasks it
 * is keeping are held in its own task set, which is where the running and
 * pending counts are read from: whatever starts and stops them hands them over
 * and takes them back, so nothing here schedules anything.
 */
export class SimEcsService {
  public readonly tasks = new SimEcsServiceTaskSet();
  public readonly tags: SimEcsTags;

  #taskDefinitionArn: SimArn;
  #desiredCount: number;
  #status: SimEcsServiceStatus = "ACTIVE";
  #launch: SimEcsLaunchSettings;
  #tagging: SimEcsServiceTagging;
  #deployment: SimEcsServiceDeploymentRecord;

  private readonly identity: SimEcsServiceIdentity;

  constructor(properties: SimEcsServiceProperties) {
    this.identity = new SimEcsServiceIdentity(properties);
    this.#taskDefinitionArn = properties.taskDefinitionArn;
    this.#desiredCount = properties.desiredCount;
    this.#launch = properties.launch;
    this.#tagging = properties.tagging;
    this.#deployment = new SimEcsServiceDeploymentRecord(properties.createdAt);
    this.tags = new SimEcsTags(properties.tags);
  }

  /** The name this service is named by within its cluster. */
  get serviceName(): string {
    return this.identity.serviceName;
  }

  /** The ARN this service is named by anywhere outside its cluster. */
  get serviceArn(): SimArn {
    return this.identity.serviceArn;
  }

  /** The cluster this service runs in. */
  get clusterName(): string {
    return this.identity.clusterName;
  }

  /** The launch type this service's tasks have, where one was given. */
  get launchType(): string | undefined {
    return this.#launch.launchType;
  }

  /** How this service launches its tasks. */
  get launch(): SimEcsLaunchSettings {
    return this.#launch;
  }

  /** Where this service's tasks take their tags from. */
  get tagging(): SimEcsServiceTagging {
    return this.#tagging;
  }

  /** The deployment this service's tasks belong to. */
  get deploymentId(): string {
    return this.#deployment.id;
  }

  /**
   * The load balancers this service was created with, as it declared them.
   */
  get loadBalancers(): readonly SimEcsServiceLoadBalancer[] {
    return this.identity.loadBalancers;
  }

  /**
   * The target groups this service registers its tasks into.
   *
   * This is the same declaration read once and checked, and it is what both
   * ends of a served request go through: the tasks are registered into these
   * target groups as they start, and a request routed to one of those groups
   * finds this service by reading them back.
   */
  get registrations(): readonly SimEcsServiceRegistration[] {
    return this.identity.registrations;
  }

  /** The revision this service is currently running. */
  get taskDefinitionArn(): SimArn {
    return this.#taskDefinitionArn;
  }

  /** How many tasks this service is being kept at. */
  get desiredCount(): number {
    return this.#desiredCount;
  }

  /**
   * Whether this service is still the one a request naming it reaches.
   */
  isActive(): boolean {
    return this.#status === "ACTIVE";
  }

  /**
   * Keep this service at a different number of tasks.
   */
  scaleTo(desiredCount: number, at: Date): void {
    this.#desiredCount = desiredCount;
    this.#deployment.touch(at);
  }

  /**
   * Change how this service launches and tags the tasks it starts from now on.
   */
  settleOn(changes: SimEcsServiceSettingsChanges): void {
    // Both are made before either is kept, since making one can refuse.
    const launch = this.#launch.updatedWith(changes);
    const tagging = this.#tagging.updatedWith(changes);

    this.#launch = launch;
    this.#tagging = tagging;
  }

  /**
   * Begin a new deployment of this service, on the revision given.
   */
  deploy(taskDefinitionArn: SimArn, at: Date): void {
    this.#taskDefinitionArn = taskDefinitionArn;
    this.#deployment = new SimEcsServiceDeploymentRecord(at);
  }

  /**
   * Mark this service deleted.
   *
   * It stays describable as `INACTIVE` rather than being removed, which is what
   * real ECS does with a deleted service: something holding its ARN can still
   * find out what became of it. Its desired count goes to zero, because a
   * deleted service is keeping nothing running.
   */
  markDeleted(): void {
    this.#status = "INACTIVE";
    this.#desiredCount = 0;
  }

  /**
   * This service as `DescribeServices` reports it.
   *
   * The `events` are empty. Real ECS writes messages there for a person to
   * read.
   */
  toOutput(included?: SimEcsTagInclude): SimEcsServiceDetail {
    return {
      ...this.identity.toOutput(),
      ...this.#tagging.toOutput(),
      enableExecuteCommand: false,
      ...this.#launch.toOutput(),
      deployments: this.isActive() ? [this.#deployment.toOutput(this)] : [],
      events: [],
      tags: included?.tags === true ? this.tags.toOutput() : [],
      status: this.#status,
      desiredCount: this.#desiredCount,
      runningCount: this.tasks.runningCount,
      pendingCount: this.tasks.pendingCount,
      taskDefinition: this.#taskDefinitionArn,
      schedulingStrategy: simEcsReplicaSchedulingStrategy,
    };
  }
}

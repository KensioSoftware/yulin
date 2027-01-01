import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimUpdateServiceCommandInput } from "../../command/update-service/update-service.command.js";
import type { SimEcsService } from "../../service/sim-ecs-service.js";
import type { SimEcsTag } from "../../task-definition/sim-ecs-task-definition-parts.js";
import type { SimCreateServiceCommandInput } from "../../command/create-service/create-service.command.js";
import type { SimEcsServiceLoadBalancer } from "../../service/sim-ecs-service-detail.js";
import { SimCfnEcsPropertyReader } from "../property/sim-cfn-ecs-property-reader.js";
import { SimCfnEcsServiceName } from "./sim-cfn-ecs-service-name.js";
import { SimCfnEcsServicePropertyRules } from "./sim-cfn-ecs-service-property-rules.js";

/**
 * How many tasks a service that declares no count keeps running.
 *
 * Real CloudFormation documents one task for a new service that leaves
 * `DesiredCount` out, so a template that leaves it out gets a service that is
 * running rather than one scaled to nothing.
 */
const defaultDesiredCount = 1;

const capacityProviderStrategy = "CapacityProviderStrategy";

interface SimCfnEcsServicePropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * Reads AWS::ECS::Service CloudFormation properties into CreateService input.
 *
 * Both of the things a service is made of arrive as strings that have already
 * been resolved: `Cluster` is a `Ref` to a cluster, which is its name, or an
 * ARN, and `TaskDefinition` is a `Ref` to a task definition, which is the ARN
 * of the revision the stack registered, or an ARN, or a family. Simulated ECS
 * takes each of those forms already, so both are passed on as they resolved
 * rather than being taken apart here.
 */
export class SimCfnEcsServiceProperties {
  private readonly resource: SimCfnResource;
  private readonly reader: SimCfnEcsPropertyReader;
  private readonly rules: SimCfnEcsServicePropertyRules;

  constructor(properties: SimCfnEcsServicePropertiesProperties) {
    this.resource = properties.resource;
    this.reader = new SimCfnEcsPropertyReader(properties);
    this.rules = new SimCfnEcsServicePropertyRules({
      properties: properties.properties,
      ignorer: properties.resource,
    });
  }

  /**
   * The CreateService input this Resource declares.
   */
  createServiceInput(): SimCreateServiceCommandInput {
    const reader = this.reader;

    return {
      cluster: reader.text("Cluster"),
      serviceName: this.serviceName(),
      taskDefinition: reader.text("TaskDefinition"),
      desiredCount: this.desiredCount(),
      launchType: reader.text("LaunchType"),
      schedulingStrategy: reader.text("SchedulingStrategy"),
      loadBalancers: reader.apiList<SimEcsServiceLoadBalancer>("LoadBalancers"),
      capacityProviderStrategy: reader.apiList(capacityProviderStrategy),
      platformVersion: reader.text("PlatformVersion"),
      networkConfiguration: reader.apiRecord("NetworkConfiguration"),
      enableExecuteCommand: reader.flag("EnableExecuteCommand"),
      enableECSManagedTags: reader.flag("EnableECSManagedTags"),
      propagateTags: reader.text("PropagateTags"),
      tags: this.tags(),
    };
  }

  /**
   * The UpdateService input that brings a deployed service to this Resource.
   *
   * The template is the whole of what the service should be, so a setting it
   * leaves out goes back to its default. The desired count is the exception.
   * CloudFormation leaves the count of an existing service alone when the
   * template gives none.
   */
  updateServiceInput(service: SimEcsService): SimUpdateServiceCommandInput {
    const reader = this.reader;
    const { platformVersion, networkConfiguration } = service.launch.toOutput();

    return {
      cluster: service.clusterName,
      service: service.serviceName,
      taskDefinition: reader.text("TaskDefinition"),
      desiredCount: reader.wholeNumber("DesiredCount"),
      capacityProviderStrategy: reader.apiList(capacityProviderStrategy) ?? [],
      platformVersion:
        reader.text("PlatformVersion") ??
        (platformVersion === undefined ? undefined : "LATEST"),
      networkConfiguration:
        reader.apiRecord("NetworkConfiguration") ??
        (networkConfiguration === undefined ? undefined : {}),
      enableExecuteCommand: reader.flag("EnableExecuteCommand") ?? false,
      enableECSManagedTags: reader.flag("EnableECSManagedTags") ?? false,
      propagateTags: reader.text("PropagateTags") ?? "NONE",
    };
  }

  /**
   * The tags the service holds.
   */
  tags(): readonly SimEcsTag[] | undefined {
    return this.reader.apiList<SimEcsTag>("Tags");
  }

  /**
   * The service name.
   *
   * An unnamed service is named after the stack and the logical ID, as real
   * CloudFormation names one, so a test can find the service the stack it
   * deployed created.
   */
  serviceName(): string {
    return (
      this.reader.text("ServiceName") ??
      new SimCfnEcsServiceName({
        stackName: this.resource.stackName,
        logicalId: this.resource.logicalId,
      }).value
    );
  }

  /**
   * How many tasks the service keeps running.
   */
  desiredCount(): number {
    return this.reader.wholeNumber("DesiredCount") ?? defaultDesiredCount;
  }

  /**
   * Record the properties the service is created without acting on.
   */
  recordIgnoredProperties(): void {
    this.rules.apply();
  }
}

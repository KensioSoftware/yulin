import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { authorizeSimLogsVendedLogDelivery } from "../../delivery/cloudfront/sim-logs-vended-log-delivery.js";
import {
  simLogsAnyDeliverySourceArn,
  simLogsDeliverySourceArn,
} from "../../delivery/sim-logs-delivery-arn.js";
import type { SimLogsDeliverySourceResources } from "../../delivery/sim-logs-delivery-source-resources.js";
import {
  requireSimLogsDeliverySource,
  requiredSimLogsDeliveredService,
} from "../../delivery/sim-logs-delivery-source-service.js";
import { SimLogsDeliverySource } from "../../delivery/sim-logs-delivery-source.js";
import type { SimLogsDeliverySourceStore } from "../../delivery/sim-logs-delivery-source-store.js";
import type { SimLogsDeliveryStore } from "../../delivery/sim-logs-delivery-store.js";
import { SimLogsResourceNotFoundException } from "../../error/sim-logs.error.js";
import type { SimLogsAuthorizer } from "../authorize/sim-logs-authorizer.js";
import { SimLogsPage } from "../sim-logs-page.js";
import type { SimLogsRequestOptions } from "../sim-logs-request-options.js";
import type {
  SimGetDeliverySourceCommand,
  SimGetDeliverySourceCommandOutput,
  SimDeleteDeliverySourceCommand,
  SimDeleteDeliverySourceCommandOutput,
  SimDescribeDeliverySourcesCommand,
  SimDescribeDeliverySourcesCommandOutput,
  SimPutDeliverySourceCommand,
  SimPutDeliverySourceCommandOutput,
} from "./delivery-source.command.js";
import { simLogsDeliverySourceDetail } from "./sim-logs-delivery-detail.js";
import { refuseSimLogsDeliverySourceInUse } from "./sim-logs-delivery-in-use.js";
import {
  refuseUnsimulatedDeliveryTags,
  requiredSimLogsDeliveryValue,
} from "./sim-logs-delivery-input.js";

/** The largest page the delivery listings take, as real CloudWatch Logs does. */
const maximumDescribeLimit = 50;

interface SimLogsDeliverySourceCommandsProperties {
  readonly sources: SimLogsDeliverySourceStore;
  readonly deliveries: SimLogsDeliveryStore;
  readonly authorizer: SimLogsAuthorizer;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly resources: SimLogsDeliverySourceResources;
}

/**
 * The commands that put, describe and remove delivery sources.
 */
export class SimLogsDeliverySourceCommands {
  readonly #sources: SimLogsDeliverySourceStore;
  readonly #deliveries: SimLogsDeliveryStore;
  readonly #authorizer: SimLogsAuthorizer;
  readonly #scope: SimAwsAccountRegionScope;
  readonly #resources: SimLogsDeliverySourceResources;

  constructor(properties: SimLogsDeliverySourceCommandsProperties) {
    this.#sources = properties.sources;
    this.#deliveries = properties.deliveries;
    this.#authorizer = properties.authorizer;
    this.#scope = properties.accountRegionScope;
    this.#resources = properties.resources;
  }

  /**
   * Put a delivery source over a resource whose logs are to be delivered.
   *
   * The service is read from the resource ARN, as real CloudWatch Logs reads
   * it. The caller is then checked against that service as well, because
   * delivering a resource's logs is a permission the service owning it holds.
   * The region the request was made in has to be one that service's delivery
   * can be set up from, and the ARN is then resolved to a resource the account
   * holds. A source over a distribution the account never created fails here,
   * ahead of the delivery that would have carried nothing.
   */
  putDeliverySource(
    command: SimPutDeliverySourceCommand,
    options?: SimLogsRequestOptions,
  ): SimPutDeliverySourceCommandOutput {
    const input = command.input;
    const name = requiredSimLogsDeliveryValue(input.name, "name");
    const resourceArn = requiredSimLogsDeliveryValue(
      input.resourceArn,
      "resourceArn",
    );
    const logType = requiredSimLogsDeliveryValue(input.logType, "logType");

    refuseUnsimulatedDeliveryTags(input.tags, "PutDeliverySource");
    this.#authorizer.authorizeResource(
      "logs:PutDeliverySource",
      simLogsDeliverySourceArn(this.#scope, name),
      options?.caller,
    );

    const service = requiredSimLogsDeliveredService(resourceArn);

    authorizeSimLogsVendedLogDelivery({
      authorizer: this.#authorizer,
      service,
      resourceArn,
      caller: options?.caller,
    });

    requireSimLogsDeliverySource({
      service,
      regionName: this.#scope.regionName,
      logType,
    });

    const absent = this.#resources.refusalFor(resourceArn);

    if (absent !== undefined) {
      throw new SimLogsResourceNotFoundException(absent);
    }

    const source = new SimLogsDeliverySource({
      name,
      resourceArn,
      logType,
      service,
      accountRegionScope: this.#scope,
    });

    this.#sources.put(source);

    return {
      $metadata: {},
      deliverySource: simLogsDeliverySourceDetail(source),
    };
  }

  /**
   * Describe the delivery sources in this scope, in the order they were put.
   */
  describeDeliverySources(
    command: SimDescribeDeliverySourcesCommand,
    options?: SimLogsRequestOptions,
  ): SimDescribeDeliverySourcesCommandOutput {
    const input = command.input;

    this.#authorizer.authorizeResource(
      "logs:DescribeDeliverySources",
      simLogsAnyDeliverySourceArn(this.#scope),
      options?.caller,
    );

    const page = new SimLogsPage({
      listed: this.#sources.all,
      limit: input.limit,
      nextToken: input.nextToken,
      maximumLimit: maximumDescribeLimit,
    });

    return {
      $metadata: {},
      deliverySources: page.items.map((source) =>
        simLogsDeliverySourceDetail(source),
      ),
      nextToken: page.nextToken,
    };
  }

  /**
   * Get one delivery source by its name.
   */
  getDeliverySource(
    command: SimGetDeliverySourceCommand,
    options?: SimLogsRequestOptions,
  ): SimGetDeliverySourceCommandOutput {
    const name = requiredSimLogsDeliveryValue(command.input.name, "name");

    this.#authorizer.authorizeResource(
      "logs:GetDeliverySource",
      simLogsDeliverySourceArn(this.#scope, name),
      options?.caller,
    );

    return {
      $metadata: {},
      deliverySource: simLogsDeliverySourceDetail(this.#sources.require(name)),
    };
  }

  /**
   * Remove a delivery source no delivery is carrying logs from.
   */
  deleteDeliverySource(
    command: SimDeleteDeliverySourceCommand,
    options?: SimLogsRequestOptions,
  ): SimDeleteDeliverySourceCommandOutput {
    const name = requiredSimLogsDeliveryValue(command.input.name, "name");

    this.#authorizer.authorizeResource(
      "logs:DeleteDeliverySource",
      simLogsDeliverySourceArn(this.#scope, name),
      options?.caller,
    );

    refuseSimLogsDeliverySourceInUse(this.#deliveries, name);
    this.#sources.delete(name);

    return { $metadata: {} };
  }
}

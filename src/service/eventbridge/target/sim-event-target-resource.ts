/**
 * How one service writes the resource part of an ARN a rule can deliver to.
 *
 * Most of these services write more than one kind of resource. A layer and a
 * function are both Lambda ARNs, and only the function is a target.
 */
interface SimEventTargetResourceShape {
  readonly resource: RegExp;
  readonly noun: string;
  readonly example: string;
}

/**
 * The services a simulated rule can send an event to.
 */
const shapes = {
  lambda: {
    // oxlint-disable-next-line security/detect-unsafe-regex -- no nested quantifier.
    resource: /^function:(?<name>[^:]+)(?::(?<qualifier>[^:]*))?/u,
    noun: "function",
    example: "function:<function-name>",
  },
  sqs: { resource: /^(?<name>.+)$/u, noun: "queue", example: "<queue-name>" },
  sns: { resource: /^(?<name>.+)$/u, noun: "topic", example: "<topic-name>" },
  ecs: {
    resource: /^cluster\/(?<name>[^/]+)$/u,
    noun: "cluster",
    example: "cluster/<cluster-name>",
  },
  states: {
    resource: /^stateMachine:(?<name>[^:]+)/u,
    noun: "state machine",
    example: "stateMachine:<state-machine-name>",
  },
  kinesis: {
    resource: /^stream\/(?<name>[^/]+)$/u,
    noun: "stream",
    example: "stream/<stream-name>",
  },
  firehose: {
    resource: /^deliverystream\/(?<name>[^/]+)$/u,
    noun: "delivery stream",
    example: "deliverystream/<delivery-stream-name>",
  },
  logs: {
    resource: /^log-group:(?<name>[^:]+)(?::\*)?$/u,
    noun: "log group",
    example: "log-group:<log-group-name>",
  },
  events: {
    resource: /^event-bus\/(?<name>.+)$/u,
    noun: "event bus",
    example: "event-bus/<event-bus-name>",
  },
} as const satisfies Record<string, SimEventTargetResourceShape>;

export type SimEventTargetService = keyof typeof shapes;

/**
 * How each service a rule delivers to writes its resource.
 */
export const simEventTargetResourceShapes: ReadonlyMap<
  string,
  SimEventTargetResourceShape
> = new Map(Object.entries(shapes));

/**
 * Whether a service name is one this simulation delivers to.
 */
export function isSimEventTargetService(
  value: string | undefined,
): value is SimEventTargetService {
  return value !== undefined && simEventTargetResourceShapes.has(value);
}

import {
  simElbV2ChoiceAttribute,
  simElbV2FlagAttribute,
  simElbV2RangeAttribute,
  type SimElbV2AttributeDefinition,
  type SimElbV2AttributeRequirement,
} from "../attribute/sim-elbv2-attribute-definition.js";

/**
 * The attribute deciding whether a Lambda target exchanges headers and query
 * string parameters as arrays of values.
 */
export const simElbV2MultiValueHeadersAttribute =
  "lambda.multi_value_headers.enabled";

const algorithmAttribute = "load_balancing.algorithm.type";

const oneWeekSeconds = 604_800;
const oneDaySeconds = "86400";

/** The most targets ELB lets one target group hold. */
const mostTargets = 1000;

/**
 * The start of every cookie name a load balancer keeps for itself.
 */
const reservedCookiePrefix = "AWSALB";

/**
 * The attributes a target group of any type has.
 */
const sharedAttributes: readonly SimElbV2AttributeDefinition[] = [
  simElbV2FlagAttribute("stickiness.enabled"),
  simElbV2ChoiceAttribute("stickiness.type", ["lb_cookie", "app_cookie"]),
  simElbV2ChoiceAttribute("load_balancing.cross_zone.enabled", [
    "use_load_balancer_configuration",
    "true",
    "false",
  ]),
  simElbV2RangeAttribute(
    "target_group_health.dns_failover.minimum_healthy_targets.count",
    { initial: "1", minimum: 1, maximum: mostTargets, or: "off" },
  ),
  simElbV2RangeAttribute(
    "target_group_health.dns_failover.minimum_healthy_targets.percentage",
    { initial: "off", minimum: 1, maximum: 100, or: "off" },
  ),
  simElbV2RangeAttribute(
    "target_group_health.unhealthy_state_routing.minimum_healthy_targets.count",
    { initial: "1", minimum: 1, maximum: mostTargets },
  ),
  simElbV2RangeAttribute(
    "target_group_health.unhealthy_state_routing.minimum_healthy_targets.percentage",
    { initial: "off", minimum: 1, maximum: 100, or: "off" },
  ),
];

/**
 * The attributes of a target group holding a Lambda function.
 *
 * https://docs.aws.amazon.com/elasticloadbalancing/latest/APIReference/API_TargetGroupAttribute.html
 */
export const simElbV2LambdaTargetGroupAttributes: readonly SimElbV2AttributeDefinition[] =
  [
    ...sharedAttributes,
    simElbV2FlagAttribute(simElbV2MultiValueHeadersAttribute),
  ];

/**
 * The attributes of a target group holding addresses.
 */
export const simElbV2IpTargetGroupAttributes: readonly SimElbV2AttributeDefinition[] =
  [
    ...sharedAttributes,
    simElbV2RangeAttribute("deregistration_delay.timeout_seconds", {
      initial: "300",
      minimum: 0,
      maximum: 3600,
    }),
    simElbV2ChoiceAttribute(algorithmAttribute, [
      "round_robin",
      "least_outstanding_requests",
      "weighted_random",
    ]),
    simElbV2ChoiceAttribute("load_balancing.algorithm.anomaly_mitigation", [
      "off",
      "on",
    ]),
    simElbV2RangeAttribute("slow_start.duration_seconds", {
      initial: "0",
      minimum: 30,
      maximum: 900,
      or: "0",
    }),
    {
      key: "stickiness.app_cookie.cookie_name",
      initial: "",
      expected: `a cookie name that does not start with ${reservedCookiePrefix}`,
      accepts: (value): boolean => !value.startsWith(reservedCookiePrefix),
    },
    simElbV2RangeAttribute("stickiness.app_cookie.duration_seconds", {
      initial: oneDaySeconds,
      minimum: 1,
      maximum: oneWeekSeconds,
    }),
    simElbV2RangeAttribute("stickiness.lb_cookie.duration_seconds", {
      initial: oneDaySeconds,
      minimum: 1,
      maximum: oneWeekSeconds,
    }),
  ];

/**
 * What an address target group's other attributes need its routing algorithm
 * to be.
 *
 * https://docs.aws.amazon.com/elasticloadbalancing/latest/application/edit-target-group-attributes.html
 */
export const simElbV2IpTargetGroupRequirements: readonly SimElbV2AttributeRequirement[] =
  [
    {
      key: "slow_start.duration_seconds",
      off: "0",
      requires: algorithmAttribute,
      values: ["round_robin"],
    },
    {
      key: "stickiness.enabled",
      off: "false",
      requires: algorithmAttribute,
      values: ["round_robin", "least_outstanding_requests"],
    },
    {
      key: "load_balancing.algorithm.anomaly_mitigation",
      off: "off",
      requires: algorithmAttribute,
      values: ["weighted_random"],
    },
  ];

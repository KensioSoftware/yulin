import { describe, it } from "vitest";
import {
  assertArrayEquals,
  assertIdentical,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { assertDefined } from "../../util/type-guard/defined.js";
import type { SimCfnTemplateValue } from "../../service/cloudformation/template/value/sim-cfn-template-value.js";
import { terraformPlanResourceFactory } from "../../../test/terraform/plan/terraform-plan.factory.js";
import { terraformMappingContext as contextFor } from "../../../test/terraform/plan/terraform-mapping-context.js";
import type { TerraformMappingContext } from "../sim-tf-attributes.js";
import { terraformResourceFolds } from "../sim-tf-registry.js";
import { eventRule } from "./sim-tf-map-events.js";

/** The properties one fold contributes to the resource it configures. */
function foldedProperties(
  type: string,
  context: TerraformMappingContext,
  parent: Record<string, SimCfnTemplateValue> = {},
): Record<string, SimCfnTemplateValue> {
  const fold = terraformResourceFolds.get(type);

  assertDefined(fold, `A fold for ${type}`);

  return fold.properties(context, parent);
}

describe("mapping an EventBridge rule", () => {
  it("records the tags simulated EventBridge refuses", () => {
    // Given a tagged rule. Rule tags never reach PutRule, so a tagged rule
    // would otherwise deploy and lose them without a word, and simulated
    // EventBridge refuses the property rather than let that happen
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_event_rule",
          name: "nightly",
          values: {
            name: "orders-nightly",
            schedule_expression: "cron(0 2 * * ? *)",
            tags_all: { Application: "orders" },
          },
        }),
      ],
    });
    const mapped = eventRule(context);

    // When it is mapped
    // Then no Tags property is sent and the attribute is recorded
    assertUndefined(mapped.Properties["Tags"]);
    assertArrayEquals(mapped.lost ?? [], ["tags"]);
  });

  it("records a rule state simulated EventBridge refuses", () => {
    // Given a rule matching CloudTrail management events, which nothing here
    // delivers
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_event_rule",
          name: "audit",
          values: {
            name: "orders-audit",
            state: "ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS",
          },
        }),
      ],
    });
    const mapped = eventRule(context);

    // When it is mapped
    // Then no State is sent and the attribute is recorded. The rule is enabled,
    // which is what simulated EventBridge says the state amounts to here
    assertUndefined(mapped.Properties["State"]);
    assertArrayEquals(mapped.lost ?? [], ["state"]);
  });

  it("disables a rule the configuration turned off by the older attribute", () => {
    // Given a rule using `is_enabled`, which the provider deprecated in favour
    // of `state`
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_event_rule",
          name: "nightly",
          values: {
            name: "orders-nightly",
            schedule_expression: "cron(0 2 * * ? *)",
            is_enabled: false,
          },
        }),
      ],
    });

    // When it is mapped
    // Then the rule is disabled, rather than firing on a schedule the
    // configuration turned off
    assertIdentical(eventRule(context).Properties["State"], "DISABLED");
  });

  it("adds each target to the list the rule already carries", () => {
    // Given two targets of one rule, which Terraform declares as two
    // resources and CloudFormation holds as one Targets list
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_event_target",
          name: "reporter",
          values: { rule: "orders-nightly", target_id: "reporter", arn: "b" },
        }),
      ],
    });

    // When the second is folded into a rule the first already contributed to
    // Then it is added rather than replacing what is there
    assertObjectEquals(
      foldedProperties("aws_cloudwatch_event_target", context, {
        Targets: [{ Id: "processor", Arn: "a" }],
      }),
      {
        Targets: [
          { Id: "processor", Arn: "a" },
          { Id: "reporter", Arn: "b" },
        ],
      },
    );
  });

  it("names a target after the resource declaring it when it has no id", () => {
    // Given a target with no target_id, which Terraform generates at apply
    // time and the plan therefore leaves unknown
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_event_target",
          name: "nightly_processor",
          values: { rule: "orders-nightly", arn: "a" },
          unknown: { target_id: true },
        }),
      ],
    });

    // When it is folded
    // Then it is named after the resource, since simulated EventBridge refuses
    // a target with no Id and the resource name is the identifier the plan
    // does carry
    assertObjectEquals(
      foldedProperties("aws_cloudwatch_event_target", context),
      { Targets: [{ Id: "nightly_processor", Arn: "a" }] },
    );
  });

  it("contributes no target whose ARN the plan could not resolve", () => {
    // Given a target naming a function the template does not declare
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_event_target",
          name: "nightly_processor",
          values: { rule: "orders-nightly", target_id: "processor" },
          unknown: { arn: true },
          references: { arn: ["aws_lambda_function.processor.arn"] },
        }),
      ],
    });
    const fold = terraformResourceFolds.get("aws_cloudwatch_event_target");

    assertDefined(fold, "A fold for aws_cloudwatch_event_target");

    // When it is folded
    // Then nothing is added, since a target with no Arn is one simulated
    // EventBridge refuses along with the rule holding it, and the attribute is
    // recorded
    assertObjectEquals(fold.properties(context, {}), {});
    assertArrayEquals(fold.lost?.(context) ?? [], ["arn"]);
  });

  it("carries a target's role, input, retries and dead-letter queue", () => {
    // Given a target with every setting a template can say too
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_event_target",
          name: "nightly_processor",
          values: {
            rule: "orders-nightly",
            target_id: "processor",
            arn: "a",
            role_arn: "r",
            input_transformer: [
              { input_paths: { id: "$.id" }, input_template: "<id>" },
            ],
            retry_policy: [
              { maximum_event_age_in_seconds: 60, maximum_retry_attempts: 0 },
            ],
            dead_letter_config: [{ arn: "d" }],
            sqs_target: [{ message_group_id: "g" }],
          },
        }),
      ],
    });

    // When it is folded
    // Then each is on the target under its template name
    assertObjectEquals(
      foldedProperties("aws_cloudwatch_event_target", context),
      {
        Targets: [
          {
            Id: "processor",
            Arn: "a",
            RoleArn: "r",
            InputTransformer: {
              InputPathsMap: { id: "$.id" },
              InputTemplate: "<id>",
            },
            RetryPolicy: {
              MaximumEventAgeInSeconds: 60,
              MaximumRetryAttempts: 0,
            },
            DeadLetterConfig: { Arn: "d" },
            SqsParameters: { MessageGroupId: "g" },
          },
        ],
      },
    );
  });

  it("records the target settings that do not reach the rule", () => {
    // Given a target with an ECS block, and a transformer's template and a
    // dead-letter queue's ARN that the plan could not resolve
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_cloudwatch_event_target",
          name: "nightly_processor",
          values: {
            rule: "orders-nightly",
            target_id: "processor",
            arn: "a",
            input_path: "$.detail",
            input_transformer: [{ input_paths: { id: "$.id" } }],
            dead_letter_config: [{}],
            ecs_target: [{ task_count: 1 }],
            retry_policy: [],
            role_arn: null,
          },
        }),
      ],
    });
    const fold = terraformResourceFolds.get("aws_cloudwatch_event_target");

    assertDefined(fold, "A fold for aws_cloudwatch_event_target");

    // When it is folded
    // Then those blocks are recorded, and the empty ones are not
    assertArrayEquals(fold.lost?.(context) ?? [], [
      "input_transformer",
      "dead_letter_config",
      "ecs_target",
    ]);
  });
});

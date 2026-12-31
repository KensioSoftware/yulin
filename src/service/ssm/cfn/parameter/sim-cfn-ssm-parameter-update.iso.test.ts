import {
  GetParameterHistoryCommand,
  LabelParameterVersionCommand,
} from "@aws-sdk/client-ssm";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { jsonStringify } from "../../../../util/type-guard/json.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

describe("SSM CloudFormation Parameter update", () => {
  const stackName = "myapp";
  const properties = {
    Name: "/myapp/db-host",
    Type: "String",
    Value: "one",
    Tags: { team: "orders", stage: "prod" },
  };

  const template = (
    overrides: SimCfnTemplateValueRecord,
  ): {
    Resources: Record<
      string,
      { Type: string; Properties: SimCfnTemplateValueRecord }
    >;
  } => ({
    Resources: {
      DbHost: {
        Type: "AWS::SSM::Parameter",
        Properties: { ...properties, ...overrides },
      },
    },
  });

  async function deployedSimAws(
    overrides: SimCfnTemplateValueRecord = {},
  ): Promise<SimAws> {
    const simAws = new SimAws();
    const stack = await simAws
      .cloudFormation()
      .deployTemplate({ stackName, template: template(overrides) });
    await stack.waitForDeployComplete();

    return simAws;
  }

  async function update(
    simAws: SimAws,
    overrides: SimCfnTemplateValueRecord,
  ): Promise<void> {
    await simAws.cloudFormation().updateStack({
      input: {
        StackName: stackName,
        TemplateBody: jsonStringify(template(overrides)),
      },
    });
    await simAws.cloudFormation().waitForStackUpdateComplete(stackName);
  }

  it("writes a changed Value as a new version", async () => {
    // Given a deployed parameter whose version is labelled.
    const simAws = await deployedSimAws();
    await simAws.ssm().labelParameterVersion(
      new LabelParameterVersionCommand({
        Name: properties.Name,
        Labels: ["release"],
      }),
    );

    // When the Stack is updated with a new Value.
    await update(simAws, { Value: "two" });

    // Then the parameter kept its history and its label.
    const history = await simAws
      .ssm()
      .getParameterHistory(
        new GetParameterHistoryCommand({ Name: properties.Name }),
      );
    assertArrayEquals(
      history.Parameters?.map((version) => version.Value),
      ["one", "two"],
    );
    assertArrayEquals(history.Parameters[0]?.Labels, ["release"]);
  });

  it("changes tags without writing a version", async () => {
    // Given a deployed parameter with two tags.
    const simAws = await deployedSimAws();

    // When the Stack changes one tag, drops the other and adds a third.
    await update(simAws, { Tags: { team: "platform", tier: "db" } });

    // Then the parameter has the new tags and the version it had.
    const parameter = simAws.ssm().findParameter(properties.Name);
    assertNonNullable(parameter);
    assertObjectEquals(parameter.tags.record(), {
      team: "platform",
      tier: "db",
    });
    assertIdentical(parameter.currentVersion.version, 1);
  });

  it("removes every tag when the template stops declaring them", async () => {
    // Given a deployed parameter with tags.
    const simAws = await deployedSimAws();

    // When the Stack is updated with none.
    await update(simAws, { Tags: {}, Value: "two" });

    // Then the parameter has none.
    assertObjectEquals(
      simAws.ssm().findParameter(properties.Name)?.tags.record() ?? {},
      {},
    );
  });

  it("replaces the parameter when its Name changes", async () => {
    // Given a deployed parameter.
    const simAws = await deployedSimAws();

    // When the Stack is updated with another Name.
    await update(simAws, { Name: "/myapp/db-address" });

    // Then a new parameter took the place of the old one.
    assertUndefined(simAws.ssm().findParameter(properties.Name));
    assertNonNullable(simAws.ssm().findParameter("/myapp/db-address"));
  });

  it("keeps a generated name across an update", async () => {
    // Given a deployed parameter whose template names none.
    const nameless = { Name: undefined } as unknown as {
      Name: string;
    };
    const simAws = await deployedSimAws(nameless);
    const deployed = (): { name: { value: string } } | undefined =>
      simAws.cloudFormation().getStackByName(stackName)?.getResource("DbHost")
        ?.simResource as { name: { value: string } } | undefined;
    const before = deployed()?.name.value;

    // When the Stack is updated with a new Value.
    await update(simAws, { ...nameless, Value: "two" });

    // Then the parameter is the same one.
    assertNonNullable(before);
    assertIdentical(deployed()?.name.value, before);
    assertIdentical(
      simAws.ssm().findParameter(before)?.currentVersion.value.value,
      "two",
    );
  });

  it("answers GetAtt Arn", async () => {
    // Given a deployed parameter.
    const simAws = await deployedSimAws();

    // When its Arn attribute is read.
    const arn = simAws
      .cloudFormation()
      .getStackByName(stackName)
      ?.getResource("DbHost")
      ?.attributeValue("Arn");

    // Then it is the ARN of the parameter.
    assertIdentical(
      arn,
      simAws.ssm().findParameter(properties.Name)?.arn.value,
    );
  });

  it("deploys an AMI parameter as text and records the DataType", async () => {
    // Given a template naming a data type validated against EC2.
    // When it is deployed.
    const simAws = await deployedSimAws({
      Value: "ami-0123456789abcdef0",
      DataType: "aws:ec2:image",
    });

    // Then the parameter is there as text, with the property recorded.
    const ignored =
      simAws.cloudFormation().getStackByName(stackName)?.getResource("DbHost")
        ?.ignoredProperties ?? [];
    assertIdentical(
      simAws.ssm().findParameter(properties.Name)?.currentVersion.dataType,
      "text",
    );
    assertArrayLength(ignored, 1);
    assertStringIncludes(jsonStringify(ignored), "aws:ec2:image");
  });

  it("replaces the parameter when a template parameter renames it", async () => {
    // Given a parameter named through a template parameter.
    const simAws = new SimAws();
    const named = {
      Parameters: { Host: { Type: "String" } },
      ...template({ Name: { Ref: "Host" } }),
    };
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName,
      template: named,
      parameters: { Host: "/myapp/one" },
    });
    await stack.waitForDeployComplete();

    // When the same template is deployed with another value for it.
    await simAws.cloudFormation().updateStack({
      input: {
        StackName: stackName,
        TemplateBody: jsonStringify(named),
        Parameters: [{ ParameterKey: "Host", ParameterValue: "/myapp/two" }],
      },
    });
    await simAws.cloudFormation().waitForStackUpdateComplete(stackName);

    // Then a new parameter took the place of the old one.
    assertUndefined(simAws.ssm().findParameter("/myapp/one"));
    assertNonNullable(simAws.ssm().findParameter("/myapp/two"));
  });

  it("leaves the parameter alone when its tags cannot be changed", async () => {
    // Given a deployed parameter in an Account that may not tag one.
    const simAws = await deployedSimAws();
    simAws.organizations().attachServiceControlPolicy(simAws.defaultAccountId, {
      Version: "2012-10-17",
      Statement: {
        Effect: "Deny",
        Action: "ssm:AddTagsToResource",
        Resource: "*",
      },
    });

    // When the Stack changes a tag, and changes the value to one held to a
    // pattern and a tier that the deployed value could not go back to.
    await assertThrowsErrorAsync(async () =>
      update(simAws, {
        Value: "two",
        AllowedPattern: "two",
        Tier: "Advanced",
        Tags: { team: "platform" },
      }),
    );

    // Then the parameter has the value and the tags it was deployed with.
    const parameter = simAws.ssm().findParameter(properties.Name);
    assertIdentical(parameter?.currentVersion.value.value, "one");
    assertIdentical(parameter.currentVersion.version, 1);
    assertObjectEquals(parameter.tags.record(), properties.Tags);
  });

  it("puts the deployed tags back when the value is refused", async () => {
    // Given a deployed parameter with two tags.
    const simAws = await deployedSimAws();

    // When the Stack changes the tags, and the value breaks its new pattern.
    await assertThrowsErrorAsync(async () =>
      update(simAws, {
        Value: "two",
        AllowedPattern: "three",
        Tags: { team: "platform", tier: "db" },
      }),
    );

    // Then the parameter has the value and the tags it was deployed with.
    const parameter = simAws.ssm().findParameter(properties.Name);
    assertIdentical(parameter?.currentVersion.value.value, "one");
    assertObjectEquals(parameter.tags.record(), properties.Tags);
  });

  it("changes nothing when the new tags are malformed", async () => {
    // Given a deployed parameter.
    const simAws = await deployedSimAws();

    // When the Stack changes the value and declares Tags as a list.
    await assertThrowsErrorAsync(async () =>
      update(simAws, { Value: "two", Tags: [] }),
    );

    // Then the parameter is at the version it was deployed at.
    assertIdentical(
      simAws.ssm().findParameter(properties.Name)?.currentVersion.version,
      1,
    );
  });

  it("deploys without a pattern only Java compiles, and records it", async () => {
    // Given a template whose AllowedPattern uses a Java character class.
    // When it is deployed.
    const simAws = await deployedSimAws({
      AllowedPattern: String.raw`\p{Lower}+`,
    });

    // Then the parameter is there, with the property recorded.
    const ignored =
      simAws.cloudFormation().getStackByName(stackName)?.getResource("DbHost")
        ?.ignoredProperties ?? [];
    assertNonNullable(simAws.ssm().findParameter(properties.Name));
    assertArrayLength(ignored, 1);
    assertStringIncludes(jsonStringify(ignored), "AllowedPattern");
  });
});

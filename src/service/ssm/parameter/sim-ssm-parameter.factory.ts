import { AsyncMappedFactory } from "@kensio/part-factory";
import type { SimAws } from "../../aws/sim-aws.js";
import type { SimPutParameterCommandInput } from "../command/parameter/parameter.command.js";
import type { SimSsmParameter } from "./sim-ssm-parameter.js";

/**
 * Puts one parameter into the simulated AWS it is given.
 *
 * ```typescript
 * await simSsmParameterFactory.make({ Name: "/myapp/db-host" }, simAws);
 * ```
 */
export const simSsmParameterFactory = new AsyncMappedFactory<
  SimPutParameterCommandInput,
  SimSsmParameter | undefined,
  SimAws
>(
  () => ({ Name: "/myapp/db-host", Type: "String", Value: "db.internal" }),
  async (input, simAws) => {
    await simAws.ssm().putParameter({ input });

    return simAws.ssm().findParameter(String(input.Name));
  },
);

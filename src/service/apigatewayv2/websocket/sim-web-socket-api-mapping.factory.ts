import { faker } from "@faker-js/faker";
import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimAws } from "../../aws/sim-aws.js";
import type { SimApiMappingView } from "../domain/sim-api-mapping.js";
import type { SimWebSocketApi } from "./sim-web-socket-api.js";

interface SimWebSocketApiMappingInput {
  readonly domainName: string;
  readonly stage: string;
  readonly apiMappingKey: string;
}

/**
 * Maps a WebSocket API to a custom domain name, which is created if it is not
 * there yet. The mapping is at the root of the domain by default.
 */
export const simWebSocketApiMappingFactory = new AsyncMappedFactory<
  SimWebSocketApiMappingInput,
  SimApiMappingView & { readonly domainName: string },
  { readonly simAws: SimAws; readonly api: SimWebSocketApi }
>(
  () => ({
    domainName: `${faker.string.uuid()}.example.com`,
    stage: "dev",
    apiMappingKey: "",
  }),
  async ({ domainName, stage, apiMappingKey }, { simAws, api }) => {
    const service = simAws.apiGatewayV2();

    if (service.findDomainName(domainName) === undefined) {
      await service.createDomainName({ input: { DomainName: domainName } });
    }

    const mapping = await service.createApiMapping({
      input: {
        DomainName: domainName,
        ApiId: api.apiId,
        Stage: stage,
        ApiMappingKey: apiMappingKey,
      },
    });

    return { ...mapping, domainName };
  },
);

import { assertFalse, assertTrue } from "@kensio/smartass";
import { describe, it } from "vitest";

import { parametersSecretsLayerArn } from "../../../../../test/lambda/parameters-secrets-function.factory.js";
import { isSimParametersSecretsLayer } from "./sim-parameters-secrets-layer.js";

describe("AWS Parameters and Secrets Lambda extension layer", () => {
  it("is recognised under any Account in a Region AWS has added since", () => {
    // Given a Region whose publishing Account is not known here.
    const regionName = "eu-north-9";
    const layerArn = parametersSecretsLayerArn.replace(
      "us-east-1",
      "eu-north-9",
    );

    // Then the layer is recognised there, and an intrinsic a template left
    // unresolved is not.
    assertTrue(isSimParametersSecretsLayer(layerArn, regionName));
    assertFalse(isSimParametersSecretsLayer({ Ref: "Shared" }, regionName));
  });
});

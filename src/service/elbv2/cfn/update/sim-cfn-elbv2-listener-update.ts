import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCloudFormationResourceInPlaceUpdateContext } from "../../../cloudformation/resource/sim-cfn-resource.type.js";
import { simCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimElbV2Listener } from "../../listener/sim-elbv2-listener.js";
import { simElbV2DefaultSslPolicy } from "../../listener/sim-elbv2-listener-security.js";
import type { SimElbV2 } from "../../sim-elbv2.js";
import { SimCfnElbV2ListenerProperties } from "../listener/sim-cfn-elbv2-listener-properties.js";

/**
 * Apply a changed Listener Resource to the deployed listener.
 *
 * Its rules stay on it. A security policy the new template leaves out goes
 * back to the default one.
 */
export async function simCfnElbV2UpdateListener(
  elbV2: SimElbV2,
  listener: SimElbV2Listener,
  updated: SimCfnResource,
  context: SimCloudFormationResourceInPlaceUpdateContext,
): Promise<void> {
  const declared = new SimCfnElbV2ListenerProperties({
    resource: updated,
    properties: context.updatedResolvedProperties,
  });
  const input = declared.createListenerInput();

  declared.recordIgnoredProperties();

  await elbV2.modifyListener(
    {
      input: {
        ListenerArn: listener.arn,
        Port: input.Port,
        Protocol: input.Protocol,
        SslPolicy: input.SslPolicy ?? simElbV2DefaultSslPolicy,
        Certificates: input.Certificates,
        DefaultActions: input.DefaultActions,
      },
    },
    simCfnResourceCallerOptions(context.caller),
  );
}

import { SimAwsServiceRequest } from "../../../serve/controller/sim-service-controller.js";
import { stripSimAwsControlHeaders } from "../../iam/request/sim-aws-control-headers.js";
import { simAwsRequestSourceIp } from "../../iam/request/sim-aws-source-ip-header.js";
import type { SimAws } from "../../aws/sim-aws.js";
import { SimElbV2ServiceController } from "./sim-elbv2-controller.js";

/**
 * Send an HTTP request to whichever simulated load balancer its host name
 * names.
 *
 * This is the in-process way to reach a load balancer, taking the same
 * arguments as `fetch`. The host name of the URL is the load balancer's DNS
 * name and the port is the listener's, which is what a client writes on real
 * AWS too. Nothing is sent over a socket.
 *
 * The request comes from the loopback address unless an `x-sim-aws-source-ip`
 * header names another. The header is taken off before anything is routed, as
 * it is for a request the local server takes.
 *
 * A host name no load balancer answers on, and a port no listener holds, both
 * throw rather than answering: on real AWS neither reaches a load balancer at
 * all, so there is no status for either.
 */
export async function simElbV2Fetch(
  simAws: SimAws,
  input: Request | string,
  init?: RequestInit,
): Promise<Response> {
  const request = new Request(input, init);
  const sourceIp = simAwsRequestSourceIp(request.headers);

  stripSimAwsControlHeaders(request.headers);

  return await new SimElbV2ServiceController({ simAws }).handleRequest(
    new SimAwsServiceRequest({
      target: {
        service: "elbV2",
        resourceName: new URL(request.url).hostname,
      },
      request,
      sourceIp,
    }),
  );
}

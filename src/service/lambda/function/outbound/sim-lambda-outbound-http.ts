/**
 * Where an HTTP request leaving sim Lambda function code is answered by the
 * simulation instead of by the network.
 *
 * A simulated environment serves hostnames of two kinds. There are the AWS
 * service API endpoints an SDK resolves, which carry a serialized Command, and
 * there are the hostnames a simulated resource answers on: a Cognito user pool
 * domain, an API Gateway HTTP API, a load balancer, anything simulated Route53
 * resolves. Function code reaching either belongs in the simulation, and
 * reaching anything else belongs on the network, which is where it goes.
 *
 * The two questions are separate because the client has to decide before it
 * has a request to send: `http.request` hands back a stream that is written to
 * long before there is a body, so whether the simulation is answering has to
 * be settled from where the request is addressed.
 */
export interface SimLambdaOutboundHttp {
  /**
   * Whether the simulation answers requests addressed to a hostname.
   *
   * The port is the one a plain HTTP request is addressed to, and is left out
   * for any other request. It matters on `localhost`, where each port is
   * something else.
   */
  serves(hostname: string, httpPort?: number): boolean;

  /**
   * Answer one request the simulation serves.
   */
  fetch(request: Request): Promise<Response>;
}

/**
 * The port a plain HTTP request to a URL is addressed to, or nothing for a URL
 * of any other scheme.
 */
export function simLambdaHttpPort(url: {
  readonly protocol: string;
  readonly port: string;
}): number | undefined {
  if (url.protocol !== "http:") {
    return undefined;
  }

  return url.port === "" ? 80 : Number(url.port);
}

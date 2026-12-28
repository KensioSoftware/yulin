/**
 * What CloudFront knows of one viewer request from having received it.
 */
export interface SimCfViewer {
  /** The viewer's address, as `x-sim-aws-source-ip` stated it or loopback. */
  readonly ip: string;

  /** The ID CloudFront gave the request. */
  readonly requestId: string;
}

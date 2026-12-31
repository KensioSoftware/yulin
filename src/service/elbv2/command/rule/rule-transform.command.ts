/**
 * Minimal structural sim ELBv2 rewrite, one expression and its replacement.
 */
export interface SimElbV2RewriteConfig {
  readonly Regex?: string | undefined;
  readonly Replace?: string | undefined;
}

/**
 * Minimal structural sim ELBv2 configuration of a rewriting transform.
 */
export interface SimElbV2RewriteTransformConfig {
  readonly Rewrites?: readonly SimElbV2RewriteConfig[] | undefined;
}

/**
 * Minimal structural sim ELBv2 rule transform.
 *
 * https://docs.aws.amazon.com/elasticloadbalancing/latest/APIReference/API_RuleTransform.html
 */
export interface SimElbV2RuleTransformInput {
  readonly Type?: string | undefined;
  readonly HostHeaderRewriteConfig?: SimElbV2RewriteTransformConfig | undefined;
  readonly UrlRewriteConfig?: SimElbV2RewriteTransformConfig | undefined;
}

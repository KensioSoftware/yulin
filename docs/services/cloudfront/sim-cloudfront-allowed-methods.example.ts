import type { CacheBehavior } from "@aws-sdk/client-cloudfront";

/**
 * A cache Behavior that lets a write through to its Origin.
 */
export const apiBehavior: CacheBehavior = {
  PathPattern: "/api/*",
  TargetOriginId: "api-origin",
  ViewerProtocolPolicy: "https-only",
  AllowedMethods: {
    Quantity: 7,
    Items: ["GET", "HEAD", "OPTIONS", "PUT", "PATCH", "POST", "DELETE"],
  },
};

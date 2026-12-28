/**
 * What a `User-Agent` says of the device behind it, under the names of the
 * headers CloudFront reports it in.
 *
 * AWS does not publish the rules CloudFront reads a `User-Agent` by. These read
 * the platform tokens browsers write. CloudFront can report a device as more
 * than one kind, and a tablet is only a tablet here.
 *
 * https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/adding-cloudfront-headers.html
 */
export function simCfViewerDeviceHeaders(
  userAgent: string,
): Record<string, string> {
  const isAndroid = /android/iu.test(userAgent);
  const isMobileBrowser = /mobile/iu.test(userAgent);
  const isSmartTv = /smart-?tv|appletv|googletv|hbbtv/iu.test(userAgent);
  const isTablet =
    !isSmartTv &&
    (/ipad|tablet/iu.test(userAgent) || (isAndroid && !isMobileBrowser));
  const isMobile = !isSmartTv && !isTablet && isMobileBrowser;

  return {
    "cloudfront-is-android-viewer": String(isAndroid),
    "cloudfront-is-desktop-viewer": String(
      !isSmartTv && !isTablet && !isMobile,
    ),
    "cloudfront-is-ios-viewer": String(/iphone|ipad|ipod/iu.test(userAgent)),
    "cloudfront-is-mobile-viewer": String(isMobile),
    "cloudfront-is-smarttv-viewer": String(isSmartTv),
    "cloudfront-is-tablet-viewer": String(isTablet),
  };
}

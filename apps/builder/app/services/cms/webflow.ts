/** Webflow CDN hosts that CMS CSV exports point images at. The import only fetches from these. */
export const WEBFLOW_IMAGE_HOSTS: ReadonlySet<string> = new Set([
  "cdn.prod.website-files.com",
  "uploads-ssl.webflow.com",
  "assets-global.website-files.com",
  "assets.website-files.com",
]);

export const isWebflowImageUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      WEBFLOW_IMAGE_HOSTS.has(url.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
};

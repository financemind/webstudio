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

export const MAX_IMAGE_HOSTS = 5;
const HOST =
  /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const REFUSED_SUFFIXES = [".local", ".internal", ".localhost", ".home.arpa"];
/** A DNS name the user may list as an extra image source (already lowercased). */
export const isValidImageHost = (host: string): boolean =>
  HOST.test(host) &&
  host !== "localhost" &&
  REFUSED_SUFFIXES.some((s) => host.endsWith(s)) === false;

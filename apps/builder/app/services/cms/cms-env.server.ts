export type CmsEnv = { internalUrl: string; apiKey: string; publicUrl: string };

/** CMS settings for the builder server. Undefined when the CMS is not configured. */
export const getCmsEnv = (
  env: Record<string, string | undefined> = process.env
): CmsEnv | undefined => {
  const internalUrl = env.CMS_INTERNAL_URL?.trim();
  if (!internalUrl) {
    return undefined;
  }
  try {
    new URL(internalUrl);
  } catch {
    throw new Error("CMS_INTERNAL_URL is not a valid URL");
  }
  const apiKey = env.CMS_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("CMS_INTERNAL_URL is set but CMS_API_KEY is missing");
  }
  if (!/^[\x21-\x7e]+$/.test(apiKey)) {
    throw new Error("CMS_API_KEY contains invalid characters");
  }
  return {
    internalUrl: internalUrl.replace(/\/+$/, ""),
    apiKey,
    publicUrl: (env.CMS_PUBLIC_URL?.trim() || internalUrl).replace(/\/+$/, ""),
  };
};

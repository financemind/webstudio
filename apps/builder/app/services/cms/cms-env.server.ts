export type CmsEnv = { internalUrl: string; apiKey: string; publicUrl: string };

const assertHttpUrl = (name: string, value: string) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${name} must use http or https`);
  }
  if (url.username !== "" || url.password !== "") {
    throw new Error(`${name} must not contain credentials`);
  }
};

/** CMS settings for the builder server. Undefined when the CMS is not configured. */
export const getCmsEnv = (
  env: Record<string, string | undefined> = process.env
): CmsEnv | undefined => {
  const internalUrl = env.CMS_INTERNAL_URL?.trim();
  if (!internalUrl) {
    return undefined;
  }
  assertHttpUrl("CMS_INTERNAL_URL", internalUrl);
  const publicRaw = env.CMS_PUBLIC_URL?.trim();
  if (publicRaw) {
    assertHttpUrl("CMS_PUBLIC_URL", publicRaw);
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

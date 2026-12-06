/**
 * Brand layer of the Velvic fork. Everything a user sees about the product
 * name, logo, colors and external links comes from here, so the rest of the
 * builder does not need to know which brand it is running under.
 */
export const brand = {
  name: "Velvic",
  /** AGPL section 13: users of the hosted builder must be able to get the source. */
  sourceCodeUrl: "https://github.com/financemind/webstudio",
  colors: {
    yellow: "#ffc428",
    dark: "#020122",
  },
  assets: {
    icon32: "/brand/icon-32.png",
    icon192: "/brand/icon-192.png",
    icon256: "/brand/icon-256.png",
    wordmarkFont: "/brand/knewave-latin.woff2",
  },
  wordmarkFontFamily: "Velvic Knewave",
} as const;

/** Page title such as "Velvic login" or "Velvic Dashboard | Projects". */
export const brandTitle = (suffix?: string) =>
  suffix === undefined ? brand.name : `${brand.name} ${suffix}`;

/**
 * Links that pointed at the upstream vendor (pricing, documentation,
 * templates marketplace, changelog, community). They do not apply to this
 * deployment, so there is no URL: callers render nothing when it is undefined.
 */
export type BrandLinkKey =
  | "pricing"
  | "docs"
  | "templates"
  | "changelog"
  | "inception"
  | "cli"
  | "ssg"
  | "tutorial";

export const brandLink = (key: BrandLinkKey): string | undefined => {
  void key;
  return undefined;
};

export const hasBrandLink = (key: BrandLinkKey) => brandLink(key) !== undefined;

/**
 * Upgrade prompts ("Upgrade to Pro ...") have no action without a pricing
 * link, so they fall back to a neutral statement of the limit.
 */
export const brandUpgradeCopy = (upstream: string, neutral: string) =>
  hasBrandLink("pricing") ? upstream : neutral;

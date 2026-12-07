import { MAX_IMAGE_HOSTS, isValidImageHost } from "./webflow";
import type { CmsClient } from "./cms-client.server";
import type { ImageFetchResult } from "./cms-image-fetch.server";
import {
  createItem,
  saveItem,
  uploadMedia,
  type Locale,
} from "./cms-ops.server";

export type ImportField = {
  id: string;
  key: string;
  type: string;
  localized?: boolean;
  options?: string[];
  refCollectionId?: string;
  archived?: boolean;
};
export type ImportCollection = { id: string; fields: ImportField[] };
export type ImportRow = {
  name: string;
  slug: string;
  values: Record<string, string>;
};
export type RowResult = {
  slug: string;
  status: "created" | "updated" | "failed";
  id?: string;
  warnings: string[];
  error?: string;
};
export type ImportDeps = {
  client: CmsClient;
  projectId: string;
  fetchImage: (url: string) => Promise<ImageFetchResult>;
};

type Doc = Record<string, unknown>;
const MAX_ROWS = 25;
const SLUG = /^[a-z0-9][a-z0-9-]{0,95}$/;
const MAX_VALUE = 200_000;
export const MAX_VALUE_TOKENS = 100;
export const MAX_BATCH_TOKENS = 2000;
export const MAX_IMAGE_ROWS = 10;
const SAFE_URL = /^(https?:\/\/|mailto:|tel:|\/(?![/\\])|#)/i;
const countTokens = (v: string) =>
  v.split(";").filter((t) => t.trim() !== "").length;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const parseImportRequest = (
  body: unknown
):
  | { ok: true; locale: Locale; rows: ImportRow[]; imageHosts: string[] }
  | { ok: false; message: string } => {
  if (!isObject(body)) return { ok: false, message: "Body must be an object" };
  if (body.locale !== "sv" && body.locale !== "en") {
    return { ok: false, message: "locale must be sv or en" };
  }
  const rows = body.rows;
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_ROWS) {
    return { ok: false, message: `rows must have 1 to ${MAX_ROWS} items` };
  }
  const parsed: ImportRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isObject(row))
      return { ok: false, message: "Each row must be an object" };
    const { name, slug, values } = row;
    if (typeof name !== "string" || name.trim() === "" || name.length > 500) {
      return {
        ok: false,
        message: "Each row needs a name (max 500 characters)",
      };
    }
    if (typeof slug !== "string" || !SLUG.test(slug)) {
      return { ok: false, message: "Each row needs a valid slug" };
    }
    if (
      !isObject(values) ||
      Object.values(values).some(
        (v) => typeof v !== "string" || v.length > MAX_VALUE
      )
    ) {
      return { ok: false, message: "values must map field ids to text" };
    }
    if (seen.has(slug)) {
      return { ok: false, message: `Duplicate slug in batch: ${slug}` };
    }
    seen.add(slug);
    parsed.push({
      name: name.trim(),
      slug,
      values: values as Record<string, string>,
    });
  }
  let imageHosts: string[] = [];
  if (body.imageHosts !== undefined) {
    if (
      !Array.isArray(body.imageHosts) ||
      body.imageHosts.length > MAX_IMAGE_HOSTS
    ) {
      return {
        ok: false,
        message: `Invalid image host: at most ${MAX_IMAGE_HOSTS} hosts`,
      };
    }
    for (const raw of body.imageHosts) {
      const host = typeof raw === "string" ? raw.trim().toLowerCase() : "";
      if (!isValidImageHost(host)) {
        return {
          ok: false,
          message: `Invalid image host: ${String(raw).slice(0, 100)}`,
        };
      }
      imageHosts.push(host);
    }
    imageHosts = [...new Set(imageHosts)];
  }
  return { ok: true, locale: body.locale, rows: parsed, imageHosts };
};

export const convertScalar = (
  field: Pick<ImportField, "key" | "type" | "options">,
  raw: string
): { value?: unknown; warning?: string } => {
  const v = raw.trim();
  if (v === "") return {};
  const bad = (what: string) => ({
    warning: `${field.key}: "${v.slice(0, 40)}" ${what}`,
  });
  switch (field.type) {
    case "plainText":
      return v.length <= 5000
        ? { value: v }
        : { warning: `${field.key}: longer than 5000 characters` };
    case "richText":
      return { value: raw };
    case "number": {
      const n = Number(v);
      return Number.isFinite(n) ? { value: n } : bad("is not a number");
    }
    case "date": {
      const t = Date.parse(v);
      return Number.isNaN(t)
        ? bad("is not a date")
        : { value: new Date(t).toISOString() };
    }
    case "switch":
      if (/^(true|yes|1)$/i.test(v)) return { value: true };
      if (/^(false|no|0)$/i.test(v)) return { value: false };
      return bad("is not true or false");
    case "option": {
      const options = field.options ?? [];
      const match =
        options.find((o) => o === v) ??
        options.find((o) => o.toLowerCase() === v.toLowerCase());
      return match === undefined
        ? bad("is not one of the options")
        : { value: match };
    }
    case "link":
      return SAFE_URL.test(v)
        ? { value: { url: v } }
        : bad("is not a safe link");
    default:
      return {
        warning: `${field.key}: type ${field.type} can't be converted here`,
      };
  }
};

const splitList = (raw: string) =>
  raw
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s !== "");
const refSlug = (raw: string) => raw.trim().toLowerCase();

class LookupFailed extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const findBySlugs = async (
  deps: ImportDeps,
  collectionId: string,
  slugs: string[],
  locale?: Locale
) => {
  const found = new Map<string, Doc>();
  const unique = [...new Set(slugs.filter((s) => SLUG.test(s)))];
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const result = await deps.client.request<{ docs?: Doc[] }>(
      deps.projectId,
      "/api/cmsItems",
      {
        query: {
          "where[cmsCollection][equals]": collectionId,
          "where[slug][in]": chunk.join(","),
          draft: true,
          depth: 0,
          limit: chunk.length,
          ...(locale === undefined
            ? {}
            : { locale, "fallback-locale": "none" }),
        },
      }
    );
    if (result.ok === false)
      throw new LookupFailed(result.status, result.message);
    for (const doc of result.data.docs ?? []) found.set(String(doc.slug), doc);
  }
  return found;
};

export const importRows = async (
  deps: ImportDeps,
  {
    collection,
    locale,
    rows,
  }: { collection: ImportCollection; locale: Locale; rows: ImportRow[] }
): Promise<
  | { ok: true; results: RowResult[] }
  | { ok: false; status: number; message: string }
> => {
  const fields = new Map(
    collection.fields.filter((f) => f.archived !== true).map((f) => [f.id, f])
  );
  const imageFieldIds = new Set(
    [...fields.values()].filter((f) => f.type === "image").map((f) => f.id)
  );
  const imageRows = rows.filter((r) =>
    Object.entries(r.values).some(
      ([id, v]) => imageFieldIds.has(id) && v.trim() !== ""
    )
  ).length;
  if (imageRows > MAX_IMAGE_ROWS) {
    return {
      ok: false,
      status: 400,
      message: `At most ${MAX_IMAGE_ROWS} rows with images per batch`,
    };
  }
  let batchTokens = 0;
  for (const row of rows) {
    for (const [id, v] of Object.entries(row.values)) {
      const type = fields.get(id)?.type;
      if (type !== "reference" && type !== "multiReference") continue;
      const tokens = countTokens(v);
      if (tokens > MAX_VALUE_TOKENS) {
        return {
          ok: false,
          status: 400,
          message: `A reference value has more than ${MAX_VALUE_TOKENS} ;-separated items`,
        };
      }
      batchTokens += tokens;
    }
  }
  if (batchTokens > MAX_BATCH_TOKENS) {
    return {
      ok: false,
      status: 400,
      message: `A batch has more than ${MAX_BATCH_TOKENS} reference items in total`,
    };
  }
  let existing: Map<string, Doc>;
  const refIds = new Map<string, Map<string, string>>();
  try {
    existing = await findBySlugs(
      deps,
      collection.id,
      rows.map((r) => r.slug),
      locale
    );
    const slugsByRef = new Map<string, string[]>();
    for (const row of rows) {
      for (const [fieldId, raw] of Object.entries(row.values)) {
        const field = fields.get(fieldId);
        if (
          (field?.type === "reference" || field?.type === "multiReference") &&
          field.refCollectionId
        ) {
          const list = slugsByRef.get(field.refCollectionId) ?? [];
          list.push(...splitList(raw).map(refSlug));
          slugsByRef.set(field.refCollectionId, list);
        }
      }
    }
    for (const [refCollectionId, slugs] of slugsByRef) {
      const docs = await findBySlugs(deps, refCollectionId, slugs);
      refIds.set(
        refCollectionId,
        new Map([...docs].map(([slug, doc]) => [slug, String(doc.id)]))
      );
    }
  } catch (error) {
    if (error instanceof LookupFailed) {
      return {
        ok: false,
        // 400 is reserved for validation errors of the batch itself
        status: error.status === 400 ? 502 : error.status,
        message: error.message,
      };
    }
    throw error;
  }

  const images = new Map<string, Promise<{ id?: string; reason?: string }>>();
  const imageId = (url: string, alt: string) => {
    let pending = images.get(url);
    if (pending === undefined) {
      pending = (async () => {
        const fetched = await deps.fetchImage(url);
        if (fetched.ok === false) return { reason: fetched.reason };
        const uploaded = await uploadMedia(
          deps.client,
          deps.projectId,
          fetched.file,
          alt.slice(0, 500)
        );
        return uploaded.ok
          ? { id: String(uploaded.data.doc.id) }
          : { reason: uploaded.message };
      })();
      images.set(url, pending);
    }
    return pending;
  };

  const results: RowResult[] = [];
  for (const row of rows) {
    const warnings: string[] = [];
    const localized: Record<string, unknown> = {};
    const shared: Record<string, unknown> = {};
    for (const [fieldId, raw] of Object.entries(row.values)) {
      const field = fields.get(fieldId);
      if (field === undefined) {
        warnings.push(`Unknown field ${fieldId}`);
        continue;
      }
      let value: unknown;
      if (field.type === "image") {
        const url = splitList(raw)[0];
        if (url !== undefined) {
          const image = await imageId(url, row.name);
          if (image.id !== undefined) value = image.id;
          else warnings.push(`${field.key}: ${image.reason}`);
        }
      } else if (
        field.type === "reference" ||
        field.type === "multiReference"
      ) {
        const lookup =
          refIds.get(field.refCollectionId ?? "") ?? new Map<string, string>();
        const ids: string[] = [];
        for (const slug of splitList(raw).map(refSlug)) {
          const id = lookup.get(slug);
          if (id === undefined)
            warnings.push(`${field.key}: no item with slug "${slug}"`);
          else if (!ids.includes(id)) ids.push(id);
        }
        if (ids.length > 0) value = field.type === "reference" ? ids[0] : ids;
      } else {
        const converted = convertScalar(field, raw);
        if (converted.warning !== undefined) warnings.push(converted.warning);
        value = converted.value;
      }
      if (value !== undefined) {
        (field.localized ? localized : shared)[field.id] = value;
      }
    }
    const current = existing.get(row.slug);
    const saved =
      current === undefined
        ? await createItem(deps.client, deps.projectId, locale, {
            cmsCollection: collection.id,
            name: row.name,
            slug: row.slug,
            localizedData: localized,
            sharedData: shared,
          })
        : await saveItem(
            deps.client,
            deps.projectId,
            String(current.id),
            locale,
            {
              name: row.name,
              localizedData: {
                ...(isObject(current.localizedData)
                  ? current.localizedData
                  : {}),
                ...localized,
              },
              sharedData: {
                ...(isObject(current.sharedData) ? current.sharedData : {}),
                ...shared,
              },
            },
            "draft"
          );
    results.push(
      saved.ok
        ? {
            slug: row.slug,
            status: current === undefined ? "created" : "updated",
            id: String(saved.data.doc.id),
            warnings,
          }
        : {
            slug: row.slug,
            status: "failed",
            warnings,
            error:
              saved.errors.map((e) => `${e.path}: ${e.message}`).join("; ") ||
              saved.message,
          }
    );
  }
  return { ok: true, results };
};

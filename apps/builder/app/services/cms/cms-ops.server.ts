import type { CmsClient, CmsResult } from "./cms-client.server";

export type Locale = "sv" | "en";
export type ItemWrite = {
  cmsCollection?: string;
  name?: string;
  slug?: string;
  localizedData?: Record<string, unknown>;
  sharedData?: Record<string, unknown>;
};
type Doc = Record<string, unknown>;
type List = {
  docs: Doc[];
  totalDocs: number;
  page: number;
  totalPages: number;
};

const id = (value: string) => encodeURIComponent(value);
const pick = <T extends object>(source: T, keys: (keyof T)[]) =>
  Object.fromEntries(
    keys.filter((k) => source[k] !== undefined).map((k) => [k, source[k]])
  ) as Partial<T>;

export const listCollections = (
  c: CmsClient,
  p: string
): Promise<CmsResult<List>> =>
  c.request(p, "/api/cmsCollections", {
    query: {
      "where[projectId][equals]": p,
      "where[archived][not_equals]": "true",
      depth: 0,
      limit: 100,
      sort: "name",
    },
  });

export const getCollection = (
  c: CmsClient,
  p: string,
  collectionId: string
): Promise<CmsResult<Doc>> =>
  c.request(p, `/api/cmsCollections/${id(collectionId)}`, {
    query: { depth: 0 },
  });

export const createCollection = (
  c: CmsClient,
  p: string,
  body: { name: string; itemNameSingular?: string; fields: unknown[] }
) =>
  c.request<{ doc: Doc }>(p, "/api/cmsCollections", {
    method: "POST",
    json: {
      ...pick(body, ["name", "itemNameSingular", "fields"]),
      projectId: p,
    },
  });

export const updateCollection = (
  c: CmsClient,
  p: string,
  collectionId: string,
  body: {
    name?: string;
    itemNameSingular?: string;
    fields?: unknown[];
    archived?: boolean;
  }
) =>
  c.request<{ doc: Doc }>(p, `/api/cmsCollections/${id(collectionId)}`, {
    method: "PATCH",
    json: pick(body, ["name", "itemNameSingular", "fields", "archived"]),
  });

export const deleteCollection = (
  c: CmsClient,
  p: string,
  collectionId: string
) =>
  c.request<{ doc: Doc }>(p, `/api/cmsCollections/${id(collectionId)}`, {
    method: "DELETE",
  });

export const listItems = (
  c: CmsClient,
  p: string,
  q: {
    collectionId: string;
    locale: Locale;
    page?: number;
    limit?: number;
    search?: string;
  }
): Promise<CmsResult<List>> =>
  c.request(p, "/api/cmsItems", {
    query: {
      "where[cmsCollection][equals]": q.collectionId,
      "where[name][like]": q.search?.trim().slice(0, 100) || undefined,
      draft: true,
      locale: q.locale,
      "fallback-locale": "none",
      depth: 0,
      page: q.page ?? 1,
      limit: Math.min(q.limit ?? 50, 100),
      sort: "-updatedAt",
    },
  });

export const getItem = (
  c: CmsClient,
  p: string,
  itemId: string,
  locale: Locale
): Promise<CmsResult<Doc>> =>
  c.request(p, `/api/cmsItems/${id(itemId)}`, {
    query: { draft: true, locale, "fallback-locale": "none", depth: 0 },
  });

const itemBody = (body: ItemWrite) =>
  pick(body, ["cmsCollection", "name", "slug", "localizedData", "sharedData"]);

export const createItem = (
  c: CmsClient,
  p: string,
  locale: Locale,
  body: ItemWrite
) =>
  c.request<{ doc: Doc }>(p, "/api/cmsItems", {
    method: "POST",
    query: { draft: true, locale, depth: 0 },
    json: itemBody(body),
  });

export const saveItem = (
  c: CmsClient,
  p: string,
  itemId: string,
  locale: Locale,
  body: ItemWrite,
  mode: "draft" | "publish" | "unpublish"
) => {
  // an item never moves to another collection
  const { cmsCollection: _ignored, ...rest } = body;
  return c.request<{ doc: Doc }>(p, `/api/cmsItems/${id(itemId)}`, {
    method: "PATCH",
    query:
      mode === "draft"
        ? { draft: true, locale, depth: 0 }
        : { locale, depth: 0 },
    json:
      mode === "draft"
        ? itemBody(rest)
        : {
            ...itemBody(rest),
            _status: mode === "publish" ? "published" : "draft",
          },
  });
};

export const deleteItem = (c: CmsClient, p: string, itemId: string) =>
  c.request<{ doc: Doc }>(p, `/api/cmsItems/${id(itemId)}`, {
    method: "DELETE",
  });

export const listVersions = (
  c: CmsClient,
  p: string,
  itemId: string
): Promise<CmsResult<List>> =>
  c.request(p, "/api/cmsItems/versions", {
    query: {
      "where[parent][equals]": itemId,
      sort: "-createdAt",
      depth: 0,
      limit: 50,
    },
  });

export const getVersion = (c: CmsClient, p: string, versionId: string) =>
  c.request<Doc>(p, `/api/cmsItems/versions/${id(versionId)}`, {
    query: { depth: 0 },
  });

export const restoreVersion = (c: CmsClient, p: string, versionId: string) =>
  c.request<Doc>(p, `/api/cmsItems/versions/${id(versionId)}`, {
    method: "POST",
    query: { draft: true },
  });

export const getSchedule = (c: CmsClient, p: string, itemId: string) =>
  c.request<{ docs: Doc[] }>(p, `/api/cms/items/${id(itemId)}/schedule`);

export const addSchedule = (
  c: CmsClient,
  p: string,
  itemId: string,
  body: { type: "publish" | "unpublish"; at: string; locale?: Locale }
) =>
  c.request<Doc>(p, `/api/cms/items/${id(itemId)}/schedule`, {
    method: "POST",
    json: pick(body, ["type", "at", "locale"]),
  });

export const cancelSchedule = (
  c: CmsClient,
  p: string,
  itemId: string,
  jobId: string
) =>
  c.request<Doc>(p, `/api/cms/items/${id(itemId)}/schedule/${id(jobId)}`, {
    method: "DELETE",
  });

export const uploadMedia = (
  c: CmsClient,
  p: string,
  file: File,
  alt: string
) => {
  const body = new FormData();
  body.set("file", file);
  body.set("_payload", JSON.stringify({ projectId: p, alt }));
  return c.request<{ doc: Doc }>(p, "/api/media", { method: "POST", body });
};

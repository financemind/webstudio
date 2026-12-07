import { fetch } from "~/shared/fetch.client";
import type { CmsCollection, CmsItem, FieldDefinition, Locale } from "./types";

export type ApiError = {
  status: number;
  message: string;
  errors: { path: string; message: string }[];
};
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export type List<T> = {
  docs: T[];
  totalDocs: number;
  page: number;
  totalPages: number;
};
export type ScheduleJob = {
  id: string;
  type: "publish" | "unpublish";
  locale: Locale | null;
  at: string | null;
  failed: boolean;
  error?: string;
};
export type ItemVersion = {
  id: string;
  createdAt: string;
  version: CmsItem;
};

const call = async <T>(
  path: string,
  init: RequestInit = {}
): Promise<ApiResult<T>> => {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers:
        init.body instanceof FormData
          ? init.headers
          : { "content-type": "application/json", ...init.headers },
    });
  } catch {
    return {
      ok: false,
      error: { status: 0, message: "Network error", errors: [] },
    };
  }
  // a 204 has no body
  const body: unknown = await response.json().catch(() => undefined);
  if (response.ok) {
    return { ok: true, data: body as T };
  }
  const err = (body ?? {}) as Partial<ApiError>;
  return {
    ok: false,
    error: {
      status: response.status,
      message: err.message ?? `Error ${response.status}`,
      errors: err.errors ?? [],
    },
  };
};

const q = (params: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => [k, String(v)])
  ).toString();

const e = encodeURIComponent;
const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const cmsApi = {
  config: () =>
    call<{ projectId: string; publicUrl: string; locales: Locale[] }>(
      "/rest/cms/config"
    ),
  listCollections: () => call<List<CmsCollection>>("/rest/cms/collections"),
  createCollection: (body: { name: string; fields: FieldDefinition[] }) =>
    call<{ doc: CmsCollection }>("/rest/cms/collections", send("POST", body)),
  updateCollection: (
    id: string,
    body: Partial<
      Pick<CmsCollection, "name" | "itemNameSingular" | "fields" | "archived">
    >
  ) =>
    call<{ doc: CmsCollection }>(
      `/rest/cms/collections/${e(id)}`,
      send("PATCH", body)
    ),
  deleteCollection: (id: string) =>
    call<unknown>(`/rest/cms/collections/${e(id)}`, send("DELETE")),
  listItems: (
    collectionId: string,
    locale: Locale,
    page = 1,
    search?: string,
    limit?: number
  ) =>
    call<List<CmsItem>>(
      `/rest/cms/items?${q({ collectionId, locale, page, search, limit })}`
    ),
  getItem: (id: string, locale: Locale) =>
    call<CmsItem>(`/rest/cms/items/${e(id)}?${q({ locale })}`),
  createItem: (locale: Locale, body: Record<string, unknown>) =>
    call<{ doc: CmsItem }>(
      `/rest/cms/items?${q({ locale })}`,
      send("POST", body)
    ),
  saveItem: (
    id: string,
    locale: Locale,
    mode: "draft" | "publish" | "unpublish",
    body: Record<string, unknown>
  ) =>
    call<{ doc: CmsItem }>(
      `/rest/cms/items/${e(id)}?${q({ locale, mode })}`,
      send("PATCH", body)
    ),
  deleteItem: (id: string) =>
    call<unknown>(`/rest/cms/items/${e(id)}`, send("DELETE")),
  listVersions: (id: string, locale: Locale) =>
    call<List<ItemVersion>>(
      `/rest/cms/items/${e(id)}/versions?${q({ locale })}`
    ),
  restoreVersion: (id: string, versionId: string) =>
    call<unknown>(
      `/rest/cms/items/${e(id)}/versions/${e(versionId)}`,
      send("POST")
    ),
  getSchedule: (id: string) =>
    call<{ docs: ScheduleJob[] }>(`/rest/cms/items/${e(id)}/schedule`),
  addSchedule: (
    id: string,
    body: { type: "publish" | "unpublish"; at: string; locale?: Locale }
  ) => call<unknown>(`/rest/cms/items/${e(id)}/schedule`, send("POST", body)),
  cancelSchedule: (id: string, jobId: string) =>
    call<unknown>(
      `/rest/cms/items/${e(id)}/schedule/${e(jobId)}`,
      send("DELETE")
    ),
  importRows: (
    collectionId: string,
    body: {
      locale: Locale;
      imageHosts?: string[];
      rows: { name: string; slug: string; values: Record<string, string> }[];
    }
  ) =>
    call<{
      results: {
        slug: string;
        status: "created" | "updated" | "failed";
        id?: string;
        warnings: string[];
        error?: string;
      }[];
    }>(`/rest/cms/collections/${e(collectionId)}/import`, send("POST", body)),
  publishAll: (id: string) =>
    call<{
      published: number;
      failed: { slug: string; error: string }[];
      skipped: { slug: string; at: string }[];
      remaining: number;
    }>(`/rest/cms/collections/${e(id)}/publish-all`, send("POST")),
  uploadMedia: (file: File, alt: string) => {
    const body = new FormData();
    body.set("file", file);
    body.set("alt", alt);
    return call<{ doc: { id: string; url?: string; filename?: string } }>(
      "/rest/cms/media",
      { method: "POST", body }
    );
  },
};

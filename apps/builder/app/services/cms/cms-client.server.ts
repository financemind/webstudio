import type { CmsEnv } from "./cms-env.server";

export type CmsFieldError = { path: string; message: string };
export type CmsResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; message: string; errors: CmsFieldError[] };
export type CmsRequestInit = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  body?: FormData;
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type PayloadErrorBody = {
  error?: string;
  errors?: Array<{
    message?: string;
    data?: {
      errors?: Array<{ path?: string; message?: string; label?: string }>;
    };
  }>;
};

const ITEM_PATH =
  /^\/api\/(?:cms\/items|[^/?#]+)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:[/?#]|$)/i;

const DOT_SEGMENT = /(^|\/)(\.|%2e)(\.|%2e)(\/|\?|#|$)/i;

/** Build a URL under `<internalUrl>/api/` or return undefined if the path escapes it. */
const buildUrl = (internalUrl: string, path: string): URL | undefined => {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    return undefined;
  }
  if (/[\u0000-\u0020\u007f]/.test(path) || DOT_SEGMENT.test(path)) {
    return undefined;
  }
  try {
    const base = new URL(internalUrl);
    const basePath = base.pathname.replace(/\/+$/, "");
    const url = new URL(basePath + path, base.origin);
    if (
      url.origin !== base.origin ||
      url.pathname !== basePath + path.split(/[?#]/, 1)[0] ||
      !url.pathname.startsWith(`${basePath}/api/`)
    ) {
      return undefined;
    }
    return url;
  } catch {
    return undefined;
  }
};

const toErrors = (body: PayloadErrorBody): CmsFieldError[] =>
  (body.errors?.[0]?.data?.errors ?? []).map((e) => ({
    path: e.path ?? "",
    message: e.message ?? e.label ?? "Invalid value",
  }));

export const createCmsClient = (
  env: CmsEnv,
  fetchImpl: typeof fetch = fetch
) => ({
  async request<T>(
    projectId: string,
    path: string,
    init: CmsRequestInit = {}
  ): Promise<CmsResult<T>> {
    if (!UUID.test(projectId)) {
      return { ok: false, status: 400, message: "Invalid project", errors: [] };
    }
    const target = buildUrl(env.internalUrl, path);
    if (target === undefined) {
      return {
        ok: false,
        status: 400,
        message: "Invalid CMS path",
        errors: [],
      };
    }
    const url = target;
    for (const [key, value] of Object.entries(init.query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
    const headers = new Headers({
      authorization: `users API-Key ${env.apiKey}`,
      "x-velvic-project": projectId,
    });
    let body: BodyInit | undefined;
    if (init.json !== undefined) {
      headers.set("content-type", "application/json");
      body = JSON.stringify(init.json);
    } else if (init.body !== undefined) {
      body = init.body;
    }
    let response: Response;
    let text: string;
    try {
      response = await fetchImpl(url.toString(), {
        method: init.method ?? "GET",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(init.body ? 60_000 : 15_000),
      });
      text = await response.text();
    } catch (error) {
      const name = (error as { name?: string } | undefined)?.name;
      if (name === "TimeoutError" || name === "AbortError") {
        return {
          ok: false,
          status: 504,
          message: "CMS timed out",
          errors: [],
        };
      }
      return { ok: false, status: 503, message: "CMS is offline", errors: [] };
    }
    if (response.ok && response.status === 204) {
      return { ok: true, status: 204, data: null as T };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    if (response.ok) {
      if (parsed === undefined) {
        return {
          ok: false,
          status: 502,
          message: "Invalid CMS response",
          errors: [],
        };
      }
      return { ok: true, status: response.status, data: parsed as T };
    }
    // a 403 on a single record means the record isn't in this project: report not found
    if (response.status === 403 && ITEM_PATH.test(path)) {
      return { ok: false, status: 404, message: "Not found", errors: [] };
    }
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: 502,
        message: "CMS rejected the service key",
        errors: [],
      };
    }
    if (response.status >= 500) {
      return {
        ok: false,
        status: response.status,
        message: `CMS error ${response.status}`,
        errors: [],
      };
    }
    const errorBody = (parsed ?? {}) as PayloadErrorBody;
    return {
      ok: false,
      status: response.status,
      message:
        errorBody.errors?.[0]?.message ??
        (typeof errorBody.error === "string" ? errorBody.error : undefined) ??
        `CMS error ${response.status}`,
      errors: toErrors(errorBody),
    };
  },
});

export type CmsClient = ReturnType<typeof createCmsClient>;

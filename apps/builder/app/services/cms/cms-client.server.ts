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
  errors?: Array<{
    message?: string;
    data?: {
      errors?: Array<{ path?: string; message?: string; label?: string }>;
    };
  }>;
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
    const url = new URL(path, `${env.internalUrl}/`);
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
    try {
      response = await fetchImpl(url.toString(), {
        method: init.method ?? "GET",
        headers,
        body,
      });
    } catch {
      return { ok: false, status: 503, message: "CMS is offline", errors: [] };
    }
    const parsed: unknown = await response.json().catch(() => undefined);
    if (response.ok) {
      return { ok: true, status: response.status, data: parsed as T };
    }
    const errorBody = (parsed ?? {}) as PayloadErrorBody;
    return {
      ok: false,
      status: response.status,
      message: errorBody.errors?.[0]?.message ?? `CMS error ${response.status}`,
      errors: toErrors(errorBody),
    };
  },
});

export type CmsClient = ReturnType<typeof createCmsClient>;

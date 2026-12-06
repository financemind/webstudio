import { describe, expect, test, vi } from "vitest";
import { getCmsEnv } from "./cms-env.server";
import { createCmsClient } from "./cms-client.server";

const env = {
  internalUrl: "http://cms.local:3001",
  apiKey: "k3y",
  publicUrl: "https://cms.example",
};
const project = "11111111-2222-4333-8444-555555555555";

describe("getCmsEnv", () => {
  test("is undefined when the internal url is missing", () => {
    expect(getCmsEnv({})).toBeUndefined();
  });
  test("reads all three values", () => {
    expect(
      getCmsEnv({
        CMS_INTERNAL_URL: "http://127.0.0.1:3001/",
        CMS_API_KEY: "a",
        CMS_PUBLIC_URL: "https://c.example",
      })
    ).toEqual({
      internalUrl: "http://127.0.0.1:3001",
      apiKey: "a",
      publicUrl: "https://c.example",
    });
  });
  test("throws when the url is set but the key is missing", () => {
    expect(() =>
      getCmsEnv({ CMS_INTERNAL_URL: "http://127.0.0.1:3001" })
    ).toThrow(/CMS_API_KEY/);
  });
});

describe("createCmsClient", () => {
  test("sends auth and project headers, query and json", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ docs: [] }));
    const client = createCmsClient(env, fetchImpl as unknown as typeof fetch);
    const result = await client.request(project, "/api/cmsItems", {
      method: "POST",
      query: { draft: true, locale: "sv", skip: undefined },
      json: { a: 1 },
    });
    expect(result).toEqual({ ok: true, status: 200, data: { docs: [] } });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("http://cms.local:3001/api/cmsItems?draft=true&locale=sv");
    const headers = new Headers(init.headers);
    expect(headers.get("authorization")).toBe("users API-Key k3y");
    expect(headers.get("x-velvic-project")).toBe(project);
    expect(headers.get("content-type")).toBe("application/json");
    expect(init.body).toBe('{"a":1}');
  });

  test("maps Payload validation errors", async () => {
    const body = {
      errors: [
        {
          message: "The following field is invalid: title",
          data: {
            errors: [{ path: "title", message: "Required", label: "Required" }],
          },
        },
      ],
    };
    const client = createCmsClient(env, (async () =>
      Response.json(body, { status: 400 })) as unknown as typeof fetch);
    expect(await client.request(project, "/api/cmsItems/x")).toEqual({
      ok: false,
      status: 400,
      message: "The following field is invalid: title",
      errors: [{ path: "title", message: "Required" }],
    });
  });

  test("maps plain errors and non-json bodies", async () => {
    const client = createCmsClient(
      env,
      (async () =>
        new Response("boom", { status: 500 })) as unknown as typeof fetch
    );
    expect(await client.request(project, "/api/x")).toEqual({
      ok: false,
      status: 500,
      message: "CMS error 500",
      errors: [],
    });
  });

  test("uses the plain `error` message of the schedule endpoints", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ error: "Job not found" }, { status: 404 })
    );
    const client = createCmsClient(env, fetchImpl as unknown as typeof fetch);
    expect(await client.request(project, "/api/cms/items/x/schedule")).toEqual({
      ok: false,
      status: 404,
      message: "Job not found",
      errors: [],
    });
  });
  test("reports the CMS offline when fetch throws", async () => {
    const client = createCmsClient(env, (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch);
    expect(await client.request(project, "/api/x")).toEqual({
      ok: false,
      status: 503,
      message: "CMS is offline",
      errors: [],
    });
  });

  test("refuses a non-uuid project id without calling fetch", async () => {
    const fetchImpl = vi.fn();
    const client = createCmsClient(env, fetchImpl as unknown as typeof fetch);
    expect((await client.request("nope", "/api/x")).status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("getCmsEnv validation", () => {
  test("rejects a key with spaces or control characters without echoing it", () => {
    const run = () =>
      getCmsEnv({
        CMS_INTERNAL_URL: "http://127.0.0.1:3001",
        CMS_API_KEY: "sec ret\n",
      });
    expect(run).toThrow(/CMS_API_KEY/);
    expect(run).not.toThrow(/sec ret/);
  });
  test("rejects an unparseable internal url", () => {
    expect(() =>
      getCmsEnv({ CMS_INTERNAL_URL: "not a url", CMS_API_KEY: "a" })
    ).toThrow(/CMS_INTERNAL_URL/);
  });
});

const okFetch = () => vi.fn(async () => Response.json({}));
const clientWith = (f: unknown, e = env) =>
  createCmsClient(e, f as unknown as typeof fetch);

describe("createCmsClient url safety", () => {
  test.each([
    "//evil/x",
    "/api/a/../../users",
    "/api/%2e%2e/users",
    "/api/%2E%2E/users",
    "https://evil/api/x",
    "api/x",
    "/users",
    "/api\\..\\x",
    "/api/a/.\t./users",
    "/api/a/.\n./users",
    "/api/a b",
  ])("refuses %s", async (path) => {
    const f = okFetch();
    expect(await clientWith(f).request(project, path)).toEqual({
      ok: false,
      status: 400,
      message: "Invalid CMS path",
      errors: [],
    });
    expect(f).not.toHaveBeenCalled();
  });

  test("keeps a path prefix of the internal url", async () => {
    const f = okFetch();
    const c = clientWith(f, { ...env, internalUrl: "http://h:3001/cms" });
    await c.request(project, "/api/x");
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe(
      "http://h:3001/cms/api/x"
    );
    expect((await c.request(project, "/other/x")).status).toBe(400);
  });
});

describe("createCmsClient transport", () => {
  test("uses redirect error and a timeout signal", async () => {
    const f = okFetch();
    await clientWith(f).request(project, "/api/x");
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.redirect).toBe("error");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
  test("maps timeouts to 504 and other failures to 503", async () => {
    const timeout = async () => {
      throw new DOMException("timed out", "TimeoutError");
    };
    expect(await clientWith(timeout).request(project, "/api/x")).toEqual({
      ok: false,
      status: 504,
      message: "CMS timed out",
      errors: [],
    });
    const abort = async () => {
      throw new DOMException("aborted", "AbortError");
    };
    expect((await clientWith(abort).request(project, "/api/x")).status).toBe(
      504
    );
  });
});

describe("createCmsClient responses", () => {
  test("204 gives null data", async () => {
    const f = async () => new Response(null, { status: 204 });
    expect(await clientWith(f).request(project, "/api/x")).toEqual({
      ok: true,
      status: 204,
      data: null,
    });
  });
  test("empty or unparseable 2xx is a 502", async () => {
    for (const body of ["", "<html>"]) {
      const f = async () => new Response(body, { status: 200 });
      expect(await clientWith(f).request(project, "/api/x")).toEqual({
        ok: false,
        status: 502,
        message: "Invalid CMS response",
        errors: [],
      });
    }
  });
  test("backend 401 and 403 become a 502 about the service key", async () => {
    for (const status of [401, 403]) {
      const f = async () =>
        Response.json({ errors: [{ message: "secret detail" }] }, { status });
      expect(await clientWith(f).request(project, "/api/x")).toEqual({
        ok: false,
        status: 502,
        message: "CMS rejected the service key",
        errors: [],
      });
    }
  });
  test("backend 403 on a single record is not found, on list and create it stays a key error", async () => {
    const f = async () => Response.json({ errors: [] }, { status: 403 });
    const id = crypto.randomUUID();
    for (const path of [
      `/api/cmsItems/${id}`,
      `/api/cms/items/${id}/schedule`,
    ]) {
      expect(await clientWith(f).request(project, path)).toEqual({
        ok: false,
        status: 404,
        message: "Not found",
        errors: [],
      });
    }
    for (const path of ["/api/cmsItems", "/api/cmsCollections", "/api/media"]) {
      expect(await clientWith(f).request(project, path)).toMatchObject({
        status: 502,
        message: "CMS rejected the service key",
      });
    }
    const f401 = async () => Response.json({}, { status: 401 });
    expect(
      await clientWith(f401).request(project, `/api/cmsItems/${id}`)
    ).toMatchObject({ status: 502 });
  });
  test("5xx hides the backend message, 4xx passes it", async () => {
    const body = { errors: [{ message: "stack trace here" }] };
    const f5 = async () => Response.json(body, { status: 500 });
    expect(await clientWith(f5).request(project, "/api/x")).toEqual({
      ok: false,
      status: 500,
      message: "CMS error 500",
      errors: [],
    });
    const f4 = async () => Response.json(body, { status: 404 });
    expect(await clientWith(f4).request(project, "/api/x")).toMatchObject({
      status: 404,
      message: "stack trace here",
    });
  });
});

describe("createCmsClient body reading", () => {
  test("a timeout while reading the body is a 504", async () => {
    const f = async () =>
      ({
        ok: true,
        status: 200,
        text: async () => {
          throw new DOMException("t", "TimeoutError");
        },
      }) as unknown as Response;
    expect((await clientWith(f).request(project, "/api/x")).status).toBe(504);
  });
});

describe("getCmsEnv url rules", () => {
  const base = { CMS_API_KEY: "a" };
  test.each([
    { CMS_INTERNAL_URL: "ftp://h/x" },
    { CMS_INTERNAL_URL: "http://u:p@h:3001" },
    {
      CMS_INTERNAL_URL: "http://h:3001",
      CMS_PUBLIC_URL: "javascript:alert(1)",
    },
    {
      CMS_INTERNAL_URL: "http://h:3001",
      CMS_PUBLIC_URL: "https://u:p@c.example",
    },
  ])("rejects %o", (extra) => {
    expect(() => getCmsEnv({ ...base, ...extra })).toThrow(/CMS_/);
  });
});

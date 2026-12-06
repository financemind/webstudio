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

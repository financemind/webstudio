import { describe, expect, test, vi } from "vitest";
import { guardCms, type CmsGuardDeps } from "./cms-guard.server";
import { respond } from "./cms-respond.server";

const projectId = crypto.randomUUID();
const env = {
  internalUrl: "http://cms",
  apiKey: "k",
  publicUrl: "https://cms",
};
const url = (path = "/rest/cms/collections") =>
  `https://p-${projectId}-dot-ws.example.com${path}`;
const sameOrigin = { "sec-fetch-site": "same-origin" };

const deps = (over: Partial<CmsGuardDeps> = {}): CmsGuardDeps => ({
  getEnv: () => env,
  createContext: async () => ({ authorization: { type: "user" } }),
  hasProjectPermit: vi.fn(async () => true),
  ensureApiCsrf: vi.fn(async () => {}),
  createClient: () => ({ request: vi.fn() }) as never,
  ...over,
});

const statusOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (thrown) {
    return (thrown as Response).status;
  }
};

describe("guardCms", () => {
  test("returns the project from the host and checks the permit", async () => {
    const d = deps();
    const result = await guardCms(
      new Request(url(), { headers: sameOrigin }),
      "view",
      d
    );
    expect(result.projectId).toBe(projectId);
    expect(d.hasProjectPermit).toHaveBeenCalledWith(
      { projectId, permit: "view" },
      expect.anything()
    );
    expect(d.ensureApiCsrf).not.toHaveBeenCalled();
  });
  test("checks CSRF on mutations", async () => {
    const d = deps();
    await guardCms(
      new Request(url(), { method: "POST", headers: sameOrigin }),
      "edit",
      d
    );
    expect(d.ensureApiCsrf).toHaveBeenCalled();
  });
  test("403 on a cross-origin request without credentials headers", async () => {
    expect(await statusOf(guardCms(new Request(url()), "view", deps()))).toBe(
      403
    );
  });
  test("404 when the CMS is not configured or the host has no project", async () => {
    const req = (u: string) => new Request(u, { headers: sameOrigin });
    expect(
      await statusOf(
        guardCms(req(url()), "view", deps({ getEnv: () => undefined }))
      )
    ).toBe(404);
    expect(
      await statusOf(
        guardCms(
          req("https://ws.example.com/rest/cms/collections"),
          "view",
          deps()
        )
      )
    ).toBe(404);
  });
  test("401 for anonymous and service, 403 without the permit", async () => {
    const req = () => new Request(url(), { headers: sameOrigin });
    expect(
      await statusOf(
        guardCms(
          req(),
          "view",
          deps({
            createContext: async () => ({
              authorization: { type: "anonymous" },
            }),
          })
        )
      )
    ).toBe(401);
    expect(
      await statusOf(
        guardCms(
          req(),
          "view",
          deps({
            createContext: async () => ({ authorization: { type: "service" } }),
          })
        )
      )
    ).toBe(401);
    expect(
      await statusOf(
        guardCms(req(), "build", deps({ hasProjectPermit: async () => false }))
      )
    ).toBe(403);
  });
});

describe("respond", () => {
  test("passes data and errors through with no-store headers", async () => {
    const ok = respond({ ok: true, status: 200, data: { a: 1 } }, 201);
    expect(ok.status).toBe(201);
    expect(await ok.json()).toEqual({ a: 1 });
    expect(ok.headers.get("cache-control")).toMatch(/no-store/);
    const bad = respond({
      ok: false,
      status: 400,
      message: "Invalid",
      errors: [{ path: "title", message: "Required" }],
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({
      message: "Invalid",
      errors: [{ path: "title", message: "Required" }],
    });
  });
});

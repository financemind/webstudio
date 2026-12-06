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
  test("can() checks a higher permit for the same project", async () => {
    const d = deps();
    const { can } = await guardCms(
      new Request(url(), { headers: sameOrigin }),
      "edit",
      d
    );
    await can("build");
    expect(d.hasProjectPermit).toHaveBeenLastCalledWith(
      { projectId, permit: "build" },
      expect.anything()
    );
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

describe("guardCms order and deny-by-default", () => {
  const req = (init: RequestInit = {}) =>
    new Request(url(), { headers: sameOrigin, ...init });

  test("unauthenticated callers get 401 even when the CMS is unconfigured", async () => {
    const d = deps({
      getEnv: () => undefined,
      createContext: async () => ({ authorization: { type: "anonymous" } }),
    });
    expect(await statusOf(guardCms(req(), "view", d))).toBe(401);
  });
  test("a throwing getEnv gives 500 and never logs the key", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = deps({
      getEnv: () => {
        throw new Error("CMS_API_KEY is invalid");
      },
    });
    let thrown: Response | undefined;
    try {
      await guardCms(req(), "view", d);
    } catch (e) {
      thrown = e as Response;
    }
    expect(thrown?.status).toBe(500);
    expect(((await thrown!.json()) as { message: string }).message).toBe(
      "CMS is misconfigured"
    );
    expect(spy).toHaveBeenCalledWith(
      "CMS is invalid or misconfigured:",
      "CMS_API_KEY is invalid"
    );
    spy.mockRestore();
  });
  test("token authorization reaches the permit check", async () => {
    const d = deps({
      createContext: async () => ({ authorization: { type: "token" } }),
    });
    await guardCms(req(), "view", d);
    expect(d.hasProjectPermit).toHaveBeenCalled();
  });
  test("unknown authorization types get 401", async () => {
    const d = deps({
      createContext: async () => ({ authorization: { type: "other" } }),
    });
    expect(await statusOf(guardCms(req(), "view", d))).toBe(401);
  });
  test("a CSRF failure propagates and skips the permit check", async () => {
    const d = deps({
      ensureApiCsrf: async () => {
        throw new Response("no", { status: 403 });
      },
    });
    expect(await statusOf(guardCms(req({ method: "DELETE" }), "edit", d))).toBe(
      403
    );
    expect(d.hasProjectPermit).not.toHaveBeenCalled();
  });
  test("CSRF runs for any method except GET, HEAD and OPTIONS", async () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      const d = deps();
      await guardCms(req({ method }), "view", d);
      expect(d.ensureApiCsrf).not.toHaveBeenCalled();
    }
    const d = deps();
    await guardCms(req({ method: "PUT" }), "edit", d);
    expect(d.ensureApiCsrf).toHaveBeenCalled();
  });
  test("HEAD does not skip the permit check", async () => {
    const d = deps({ hasProjectPermit: async () => false });
    expect(await statusOf(guardCms(req({ method: "HEAD" }), "view", d))).toBe(
      403
    );
  });
});

describe("guardCms createContext failures", () => {
  const req = () => new Request(url(), { headers: sameOrigin });
  test("UNAUTHORIZED errors and 401 responses give 401", async () => {
    for (const err of [
      Object.assign(new Error("x"), { code: "UNAUTHORIZED" }),
      new Response("no", { status: 401 }),
    ]) {
      const d = deps({
        createContext: async () => {
          throw err;
        },
      });
      expect(await statusOf(guardCms(req(), "view", d))).toBe(401);
    }
  });
  test("other errors give 500 and log only the message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const d = deps({
      createContext: async () => {
        throw new Error("db down");
      },
    });
    expect(await statusOf(guardCms(req(), "view", d))).toBe(500);
    expect(spy).toHaveBeenCalledWith("CMS authorization failed:", "db down");
    spy.mockRestore();
  });
});

describe("respond", () => {
  test("null data gives an empty 204", async () => {
    const r = respond({ ok: true, status: 200, data: null });
    expect(r.status).toBe(204);
    expect(await r.text()).toBe("");
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
  });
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

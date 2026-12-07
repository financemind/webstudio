import { beforeEach, describe, expect, test, vi } from "vitest";

const P = "11111111-2222-4333-8444-555555555555";
const COL = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const request = vi.fn();
const guardCms = vi.fn();
vi.mock("~/services/cms/cms-guard.server", () => ({ guardCms }));

const { action } =
  await import("~/routes/rest.cms.collections.$collectionId.publish-all");

const ok = (data: unknown) => ({ ok: true, status: 200, data });

beforeEach(() => {
  request.mockReset();
  guardCms.mockReset();
  guardCms.mockResolvedValue({
    projectId: P,
    client: { request },
    env: {},
    can: async () => true,
  });
});

const call = async (collectionId = COL, method = "POST") => {
  const req = new Request(
    `https://x/rest/cms/collections/${collectionId}/publish-all`,
    {
      method,
    }
  );
  try {
    return (await action({
      request: req,
      params: { collectionId },
      context: {},
    } as never)) as Response;
  } catch (thrown) {
    if (thrown instanceof Response) {
      return thrown;
    }
    throw thrown;
  }
};

const patches = () =>
  request.mock.calls.filter(([, , init]) => init?.method === "PATCH");

describe("publish-all route", () => {
  test("needs build", async () => {
    request.mockResolvedValue(ok({ docs: [], totalDocs: 0 }));
    await call();
    expect(guardCms.mock.calls[0]![1]).toBe("build");
  });

  test("405 for GET, 400 for a bad id", async () => {
    expect((await call(COL, "GET")).status).toBe(405);
    expect((await call("not-an-id")).status).toBe(400);
  });

  test("publishes every draft", async () => {
    request.mockImplementation(
      async (_p: string, _path: string, init: any = {}) =>
        init.method === "PATCH"
          ? ok({ doc: {} })
          : ok({
              docs: [
                { id: "i1", slug: "a" },
                { id: "i2", slug: "b" },
              ],
              totalDocs: 2,
            })
    );
    const res = await call();
    expect(await res.json()).toEqual({
      published: 2,
      failed: [],
      remaining: 0,
    });
    const list = request.mock.calls.find(
      ([, , init]) => init?.method === undefined
    )!;
    expect(list[1]).toBe("/api/cmsItems");
    expect(list[2].query).toMatchObject({
      "where[cmsCollection][equals]": COL,
      "where[_status][equals]": "draft",
      draft: true,
      depth: 0,
      limit: 50,
      sort: "createdAt",
    });
    expect(patches()).toHaveLength(2);
    for (const [, , init] of patches()) {
      expect(init.json).toEqual({ _status: "published" });
    }
  });

  test("reports failures and what remains", async () => {
    const docs = Array.from({ length: 50 }, (_, i) => ({
      id: `i${i}`,
      slug: `s${i}`,
    }));
    request.mockImplementation(
      async (_p: string, path: string, init: any = {}) => {
        if (init.method === "PATCH") {
          return path.endsWith("/i3")
            ? {
                ok: false,
                status: 400,
                message: "Invalid",
                errors: [{ path: "summary", message: "Required" }],
              }
            : ok({ doc: {} });
        }
        return ok({ docs, totalDocs: 120 });
      }
    );
    const res = await call();
    expect(await res.json()).toEqual({
      published: 49,
      failed: [{ slug: "s3", error: "summary: Required" }],
      remaining: 71,
    });
  });

  test("502 when the list call fails", async () => {
    request.mockResolvedValue({
      ok: false,
      status: 503,
      message: "down",
      errors: [],
    });
    expect((await call()).status).toBe(502);
  });
});

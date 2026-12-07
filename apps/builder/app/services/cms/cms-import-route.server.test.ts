import { beforeEach, describe, expect, test, vi } from "vitest";

const P = "11111111-2222-4333-8444-555555555555";
const COL = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const request = vi.fn();
const guardCms = vi.fn();
vi.mock("~/services/cms/cms-guard.server", () => ({ guardCms }));

const fetchImportImage = vi.fn();
vi.mock("~/services/cms/cms-image-fetch.server", () => ({ fetchImportImage }));

const { action } =
  await import("~/routes/rest.cms.collections.$collectionId.import");

const collection = {
  id: COL,
  fields: [{ id: "count", key: "count", type: "number" }],
};

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(
    async (_p: string, path: string, init: { method?: string } = {}) => {
      if (path === `/api/cmsCollections/${COL}`) {
        return { ok: true, status: 200, data: collection };
      }
      if (path === "/api/cmsItems" && init.method === undefined) {
        return { ok: true, status: 200, data: { docs: [] } };
      }
      if (path === "/api/cmsItems" && init.method === "POST") {
        return { ok: true, status: 201, data: { doc: { id: "item-new" } } };
      }
      return { ok: false, status: 500, message: "unexpected", errors: [] };
    }
  );
  guardCms.mockReset();
  guardCms.mockResolvedValue({
    projectId: P,
    client: { request },
    env: {},
    can: async () => true,
  });
});

const call = async (body: unknown, method = "POST") => {
  const req = new Request(`https://x/rest/cms/collections/${COL}/import`, {
    method,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
  try {
    return (await action({
      request: req,
      params: { collectionId: COL },
      context: {},
    } as never)) as Response;
  } catch (thrown) {
    if (thrown instanceof Response) return thrown;
    throw thrown;
  }
};

describe("import route", () => {
  test("needs build", async () => {
    await call({ locale: "sv", rows: [{ name: "A", slug: "a", values: {} }] });
    expect(guardCms.mock.calls[0]![1]).toBe("build");
  });

  test("405 for GET, 400 for a bad body", async () => {
    expect((await call(undefined, "GET")).status).toBe(405);
    expect((await call({ locale: "sv", rows: [] })).status).toBe(400);
  });

  test("returns per-row results", async () => {
    const res = await call({
      locale: "sv",
      rows: [{ name: "Ny", slug: "ny", values: { count: "2" } }],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      results: [
        { slug: "ny", status: "created", id: "item-new", warnings: [] },
      ],
    });
  });

  test("a failed lookup is a 502 with the message", async () => {
    request.mockImplementation(async (_p: string, path: string) =>
      path === `/api/cmsCollections/${COL}`
        ? { ok: true, status: 200, data: collection }
        : { ok: false, status: 503, message: "CMS is unavailable", errors: [] }
    );
    const res = await call({
      locale: "sv",
      rows: [{ name: "A", slug: "a", values: {} }],
    });
    expect(res.status).toBe(502);
  });

  test("an invalid collection id is 400", async () => {
    const req = new Request("https://x/rest/cms/collections/nope/import", {
      method: "POST",
      body: JSON.stringify({
        locale: "sv",
        rows: [{ name: "A", slug: "a", values: {} }],
      }),
    });
    try {
      const res = (await action({
        request: req,
        params: { collectionId: "nope" },
        context: {},
      } as never)) as Response;
      expect(res.status).toBe(400);
    } catch (thrown) {
      expect((thrown as Response).status).toBe(400);
    }
  });

  test("a getCollection failure is passed on", async () => {
    request.mockImplementation(async () => ({
      ok: false,
      status: 404,
      message: "Not found",
      errors: [],
    }));
    const res = await call({
      locale: "sv",
      rows: [{ name: "A", slug: "a", values: {} }],
    });
    expect(res.status).toBe(404);
  });

  test("an archived collection is 400", async () => {
    request.mockImplementation(async () => ({
      ok: true,
      status: 200,
      data: { ...collection, archived: true },
    }));
    const res = await call({
      locale: "sv",
      rows: [{ name: "A", slug: "a", values: {} }],
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Collection is archived");
  });

  test("a lookup answering 400 is a 502", async () => {
    request.mockImplementation(async (_p: string, path: string) =>
      path === `/api/cmsCollections/${COL}`
        ? { ok: true, status: 200, data: collection }
        : { ok: false, status: 400, message: "bad", errors: [] }
    );
    const res = await call({
      locale: "sv",
      rows: [{ name: "A", slug: "a", values: {} }],
    });
    expect(res.status).toBe(502);
  });

  test("listed image hosts reach the image fetcher", async () => {
    const imageCollection = {
      id: COL,
      fields: [{ id: "cover", key: "cover", type: "image" }],
    };
    request.mockImplementation(
      async (_p: string, path: string, init: { method?: string } = {}) => {
        if (path === `/api/cmsCollections/${COL}`) {
          return { ok: true, status: 200, data: imageCollection };
        }
        if (path === "/api/cmsItems" && init.method === undefined) {
          return { ok: true, status: 200, data: { docs: [] } };
        }
        if (path === "/api/cmsItems" && init.method === "POST") {
          return { ok: true, status: 201, data: { doc: { id: "item-new" } } };
        }
        return { ok: false, status: 500, message: "unexpected", errors: [] };
      }
    );
    fetchImportImage.mockResolvedValue({ ok: false, reason: "stub" });
    const url = "https://www.senzime.com/a.jpg";
    const res = await call({
      locale: "sv",
      imageHosts: ["www.senzime.com"],
      rows: [{ name: "A", slug: "a", values: { cover: url } }],
    });
    expect(res.status).toBe(200);
    expect(fetchImportImage).toHaveBeenCalledTimes(1);
    const [calledUrl, , , hosts] = fetchImportImage.mock.calls[0]!;
    expect(calledUrl).toBe(url);
    expect(hosts).toBeInstanceOf(Set);
    expect(hosts.has("www.senzime.com")).toBe(true);
  });
});

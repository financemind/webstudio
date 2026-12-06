import { describe, expect, test, vi } from "vitest";
import * as ops from "./cms-ops.server";
import type { CmsClient } from "./cms-client.server";

const p = crypto.randomUUID();
const mockClient = () => {
  const request = vi.fn(async () => ({
    ok: true as const,
    status: 200,
    data: {},
  }));
  return { client: { request } as unknown as CmsClient, request };
};
const lastCall = (request: ReturnType<typeof vi.fn>) =>
  request.mock.calls.at(-1) as unknown as [
    string,
    string,
    Record<string, unknown>,
  ];

describe("cms ops", () => {
  test("listCollections filters by project, skips archived, depth 0", async () => {
    const { client, request } = mockClient();
    await ops.listCollections(client, p);
    const [projectId, path, init] = lastCall(request);
    expect(projectId).toBe(p);
    expect(path).toBe("/api/cmsCollections");
    expect(init.query).toMatchObject({
      "where[projectId][equals]": p,
      "where[archived][not_equals]": "true",
      depth: 0,
      limit: 100,
      sort: "name",
    });
  });

  test("createCollection pins projectId from the host, not the body", async () => {
    const { client, request } = mockClient();
    await ops.createCollection(client, p, {
      name: "News",
      fields: [],
      projectId: "evil",
    } as never);
    expect(lastCall(request)[2]).toMatchObject({
      method: "POST",
      json: { name: "News", fields: [], projectId: p },
    });
  });

  test("listItems reads drafts for one locale without fallback", async () => {
    const { client, request } = mockClient();
    await ops.listItems(client, p, {
      collectionId: "c1",
      locale: "en",
      page: 2,
      search: "rap",
    });
    expect(lastCall(request)[2].query).toMatchObject({
      "where[cmsCollection][equals]": "c1",
      draft: true,
      locale: "en",
      "fallback-locale": "none",
      depth: 0,
      page: 2,
      limit: 50,
      sort: "-updatedAt",
      "where[name][like]": "rap",
    });
  });

  test("saveItem maps the three modes to explicit status", async () => {
    const { client, request } = mockClient();
    await ops.saveItem(client, p, "i1", "sv", { name: "A" }, "draft");
    expect(lastCall(request)[2]).toMatchObject({
      method: "PATCH",
      query: { draft: true, locale: "sv", depth: 0 },
      json: { name: "A" },
    });
    await ops.saveItem(client, p, "i1", "sv", { name: "A" }, "publish");
    expect(lastCall(request)[2]).toMatchObject({
      query: { locale: "sv", depth: 0 },
      json: { name: "A", _status: "published" },
    });
    await ops.saveItem(client, p, "i1", "sv", {}, "unpublish");
    expect(lastCall(request)[2]).toMatchObject({
      json: { _status: "draft" },
    });
  });

  test("saveItem never moves an item to another collection", async () => {
    const { client, request } = mockClient();
    await ops.saveItem(
      client,
      p,
      "i1",
      "sv",
      { name: "A", cmsCollection: "c2" },
      "draft"
    );
    expect(lastCall(request)[2].json).toEqual({ name: "A" });
  });

  test("listItems caps the search at 100 characters", async () => {
    const { client, request } = mockClient();
    await ops.listItems(client, p, {
      collectionId: "c1",
      locale: "sv",
      search: "a".repeat(300),
    });
    expect(
      String(
        (lastCall(request)[2].query as Record<string, unknown>)[
          "where[name][like]"
        ]
      )
    ).toHaveLength(100);
  });

  test("createItem is always a draft", async () => {
    const { client, request } = mockClient();
    await ops.createItem(client, p, "sv", {
      cmsCollection: "c1",
      name: "N",
      localizedData: {},
      sharedData: {},
    });
    expect(lastCall(request)[2]).toMatchObject({
      method: "POST",
      query: { draft: true, locale: "sv", depth: 0 },
    });
  });

  test("versions, restore and schedule hit the right paths", async () => {
    const { client, request } = mockClient();
    await ops.listVersions(client, p, "i1");
    expect(lastCall(request)[1]).toBe("/api/cmsItems/versions");
    expect(lastCall(request)[2].query).toMatchObject({
      "where[parent][equals]": "i1",
      sort: "-createdAt",
      depth: 0,
      limit: 50,
    });
    await ops.restoreVersion(client, p, "v1");
    expect(lastCall(request)[1]).toBe("/api/cmsItems/versions/v1");
    expect(lastCall(request)[2]).toMatchObject({
      method: "POST",
      query: { draft: true },
    });
    await ops.addSchedule(client, p, "i1", {
      type: "publish",
      at: "2027-01-01T08:00:00.000Z",
    });
    expect(lastCall(request)[1]).toBe("/api/cms/items/i1/schedule");
    await ops.getSchedule(client, p, "i1");
    expect(lastCall(request)[1]).toBe("/api/cms/items/i1/schedule");
    await ops.cancelSchedule(client, p, "i1", "j1");
    expect(lastCall(request)[1]).toBe("/api/cms/items/i1/schedule/j1");
    expect(lastCall(request)[2]).toMatchObject({ method: "DELETE" });
  });

  test("ids in paths are url-encoded", async () => {
    const { client, request } = mockClient();
    await ops.getItem(client, p, "a/b", "sv");
    expect(lastCall(request)[1]).toBe("/api/cmsItems/a%2Fb");
  });

  test("uploadMedia sends multipart with projectId in _payload", async () => {
    const { client, request } = mockClient();
    await ops.uploadMedia(
      client,
      p,
      new File(["x"], "a.png", { type: "image/png" }),
      "Alt"
    );
    const body = lastCall(request)[2].body as FormData;
    expect(body.get("file")).toBeInstanceOf(File);
    expect(JSON.parse(String(body.get("_payload")))).toEqual({
      projectId: p,
      alt: "Alt",
    });
  });

  test("getItem adds publishedStatus from a second non-draft read", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { id: "i1", _status: "draft" },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { id: "i1", _status: "published" },
      });
    const client = { request } as unknown as CmsClient;
    const result = await ops.getItem(client, p, "i1", "sv");
    expect(request.mock.calls[0]![2].query).toMatchObject({ draft: true });
    expect(request.mock.calls[1]![2].query).toEqual({
      "select[_status]": true,
      depth: 0,
    });
    expect(result).toMatchObject({
      ok: true,
      data: { _status: "draft", publishedStatus: "published" },
    });
  });

  test("getItem skips the second read on failure and tolerates its failure", async () => {
    const failed = { ok: false, status: 404, message: "x", errors: [] };
    const request = vi.fn().mockResolvedValueOnce(failed);
    expect(
      await ops.getItem({ request } as unknown as CmsClient, p, "i1", "sv")
    ).toBe(failed);
    expect(request).toHaveBeenCalledTimes(1);
    const r2 = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, data: { id: "i1" } })
      .mockResolvedValueOnce(failed);
    expect(
      await ops.getItem({ request: r2 } as unknown as CmsClient, p, "i1", "sv")
    ).toMatchObject({ ok: true, data: { publishedStatus: undefined } });
  });

  test("listItems merges publishedStatus for the page ids in one read", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: {
          docs: [
            { id: "a", _status: "draft" },
            { id: "b", _status: "draft" },
          ],
          totalDocs: 2,
          page: 1,
          totalPages: 1,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        data: { docs: [{ id: "a", _status: "published" }] },
      });
    const result = await ops.listItems({ request } as unknown as CmsClient, p, {
      collectionId: "c1",
      locale: "sv",
    });
    expect(request.mock.calls[1]![2].query).toEqual({
      "where[id][in]": "a,b",
      "select[_status]": true,
      depth: 0,
      limit: 2,
    });
    expect((result as { data: { docs: unknown[] } }).data.docs).toEqual([
      { id: "a", _status: "draft", publishedStatus: "published" },
      { id: "b", _status: "draft", publishedStatus: undefined },
    ]);
  });

  test("listVersions reads one locale", async () => {
    const { client, request } = mockClient();
    await ops.listVersions(client, p, "i1", "en");
    expect(lastCall(request)[2].query).toMatchObject({ locale: "en" });
  });
});

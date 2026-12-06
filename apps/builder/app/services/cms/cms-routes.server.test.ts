import { beforeEach, describe, expect, test, vi } from "vitest";

const P = "11111111-2222-4333-8444-555555555555";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const U = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const request = vi.fn();
const guardCms = vi.fn();
const can = vi.fn(async (_permit: string) => true);
vi.mock("~/services/cms/cms-guard.server", () => ({ guardCms }));

const config = await import("~/routes/rest.cms.config");
const collections = await import("~/routes/rest.cms.collections");
const collection = await import("~/routes/rest.cms.collections.$collectionId");
const items = await import("~/routes/rest.cms.items");
const item = await import("~/routes/rest.cms.items.$itemId");
const versions = await import("~/routes/rest.cms.items.$itemId.versions");
const version =
  await import("~/routes/rest.cms.items.$itemId.versions.$versionId");
const schedule = await import("~/routes/rest.cms.items.$itemId.schedule");
const job = await import("~/routes/rest.cms.items.$itemId.schedule.$jobId");
const media = await import("~/routes/rest.cms.media");

beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({
    ok: true,
    status: 200,
    data: { doc: { id: U } },
  });
  guardCms.mockReset();
  guardCms.mockResolvedValue({
    projectId: P,
    client: { request },
    env: { publicUrl: "https://cms" },
    can,
  });
});

const req = (path: string, method = "GET", body?: BodyInit) =>
  new Request(`https://x/rest/cms${path}`, { method, body });
// Remix turns a thrown Response into the HTTP response, so do the same here.
const call = async (
  fn: unknown,
  request: Request,
  params: Record<string, string> = {}
): Promise<Response> => {
  try {
    return await (fn as (a: unknown) => Promise<Response>)({
      request,
      params,
      context: {},
    });
  } catch (thrown) {
    if (thrown instanceof Response) {
      return thrown;
    }
    throw thrown;
  }
};
const lastPermit = () => guardCms.mock.calls.at(-1)?.[1];

describe("cms routes", () => {
  test("config returns project, public url and locales without calling the CMS", async () => {
    const res = await call(config.loader, req("/config"));
    expect(await res.json()).toEqual({
      projectId: P,
      publicUrl: "https://cms",
      locales: ["sv", "en"],
    });
    expect(lastPermit()).toBe("view");
    expect(request).not.toHaveBeenCalled();
  });

  test("collections: view to list, build to create (201), 405 otherwise", async () => {
    await call(collections.loader, req("/collections"));
    expect(lastPermit()).toBe("view");
    const created = await call(
      collections.action,
      req("/collections", "POST", JSON.stringify({ name: "N", fields: [] }))
    );
    expect(created.status).toBe(201);
    expect(lastPermit()).toBe("build");
    expect(
      (await call(collections.action, req("/collections", "PUT"))).status
    ).toBe(405);
  });

  test("collection: build to patch, admin to delete, view to read", async () => {
    const params = { collectionId: U };
    await call(collection.loader, req(`/collections/${U}`), params);
    expect(lastPermit()).toBe("view");
    await call(
      collection.action,
      req(`/collections/${U}`, "PATCH", "{}"),
      params
    );
    expect(lastPermit()).toBe("build");
    await call(collection.action, req(`/collections/${U}`, "DELETE"), params);
    expect(lastPermit()).toBe("admin");
    expect(
      (await call(collection.action, req(`/collections/${U}`, "POST"), params))
        .status
    ).toBe(405);
  });

  test("items list needs a uuid collectionId; create is edit and 201", async () => {
    expect(
      (await call(items.loader, req("/items?collectionId=../x"))).status
    ).toBe(400);
    expect((await call(items.loader, req("/items"))).status).toBe(400);
    expect(request).not.toHaveBeenCalled();
    await call(items.loader, req(`/items?collectionId=${U}&locale=en&page=2`));
    expect(lastPermit()).toBe("view");
    expect(request.mock.calls.at(-1)?.[2].query).toMatchObject({
      locale: "en",
      page: 2,
    });
    const created = await call(
      items.action,
      req("/items", "POST", JSON.stringify({ cmsCollection: U, name: "A" }))
    );
    expect(created.status).toBe(201);
    expect(lastPermit()).toBe("edit");
    expect((await call(items.action, req("/items", "DELETE"))).status).toBe(
      405
    );
  });

  test("item PATCH requires a mode", async () => {
    const res = await call(item.action, req(`/items/${U}`, "PATCH", "{}"), {
      itemId: U,
    });
    expect(res.status).toBe(400);
  });

  test("item PATCH publishes with explicit status", async () => {
    const res = await call(
      item.action,
      req(
        `/items/${U}?mode=publish&locale=en`,
        "PATCH",
        JSON.stringify({ name: "A" })
      ),
      { itemId: U }
    );
    expect(res.status).toBe(200);
    expect(lastPermit()).toBe("edit");
    expect(request.mock.calls.at(-1)).toEqual([
      P,
      `/api/cmsItems/${U}`,
      expect.objectContaining({
        json: { name: "A", _status: "published" },
        query: { locale: "en", depth: 0 },
      }),
    ]);
  });

  test("item PATCH drops a slug unless the user has build", async () => {
    const patch = async () => {
      request.mockClear();
      await call(
        item.action,
        req(
          `/items/${U}?mode=draft`,
          "PATCH",
          JSON.stringify({ name: "A", slug: "new" })
        ),
        { itemId: U }
      );
      return request.mock.calls.at(-1)![2].json;
    };
    can.mockResolvedValueOnce(false);
    expect(await patch()).toEqual({ name: "A" });
    expect(can).toHaveBeenLastCalledWith("build");
    can.mockResolvedValueOnce(true);
    expect(await patch()).toEqual({ name: "A", slug: "new" });
  });

  test("item GET is view, DELETE is edit, other methods 405", async () => {
    await call(item.loader, req(`/items/${U}`), { itemId: U });
    expect(lastPermit()).toBe("view");
    await call(item.action, req(`/items/${U}`, "DELETE"), { itemId: U });
    expect(lastPermit()).toBe("edit");
    expect(
      (await call(item.action, req(`/items/${U}`, "POST"), { itemId: U }))
        .status
    ).toBe(405);
  });

  test("a non-uuid id returns 400 and never reaches the client", async () => {
    const bad = { itemId: "../users" };
    expect((await call(item.loader, req("/items/x"), bad)).status).toBe(400);
    expect(
      (await call(item.action, req("/items/x?mode=draft", "PATCH", "{}"), bad))
        .status
    ).toBe(400);
    expect(
      (await call(item.action, req("/items/x", "DELETE"), bad)).status
    ).toBe(400);
    expect(
      (await call(versions.loader, req("/items/x/versions"), bad)).status
    ).toBe(400);
    expect(
      (await call(schedule.loader, req("/items/x/schedule"), bad)).status
    ).toBe(400);
    expect(
      (await call(job.action, req("/x", "DELETE"), { itemId: U, jobId: "a/b" }))
        .status
    ).toBe(400);
    expect(
      (
        await call(version.action, req("/x", "POST"), {
          itemId: U,
          versionId: "..%2f",
        })
      ).status
    ).toBe(400);
    expect(
      (await call(collection.loader, req("/x"), { collectionId: "../x" }))
        .status
    ).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });

  test("versions: view to list, edit to restore a version of this item", async () => {
    await call(versions.loader, req(`/items/${U}/versions`), { itemId: U });
    expect(lastPermit()).toBe("view");
    request.mockResolvedValue({
      ok: true,
      status: 200,
      data: { id: U, parent: U },
    });
    const res = await call(version.action, req("/x", "POST"), {
      itemId: U,
      versionId: U,
    });
    expect(res.status).toBe(200);
    expect(lastPermit()).toBe("edit");
    expect(request.mock.calls.map((c) => [c[1], c[2].method ?? "GET"])).toEqual(
      [
        [`/api/cmsItems/versions`, "GET"],
        [`/api/cmsItems/versions/${U}`, "GET"],
        [`/api/cmsItems/versions/${U}`, "POST"],
      ]
    );
    expect(
      (
        await call(version.action, req("/x", "DELETE"), {
          itemId: U,
          versionId: U,
        })
      ).status
    ).toBe(405);
  });

  test("restoring a version of another item is a 404 and restores nothing", async () => {
    request.mockResolvedValue({
      ok: true,
      status: 200,
      data: { id: U, parent: OTHER },
    });
    const res = await call(version.action, req("/x", "POST"), {
      itemId: U,
      versionId: U,
    });
    expect(res.status).toBe(404);
    expect(request).toHaveBeenCalledTimes(1);
  });

  test("schedule: view to read, edit to add (201) and cancel", async () => {
    await call(schedule.loader, req("/s"), { itemId: U });
    expect(lastPermit()).toBe("view");
    const added = await call(
      schedule.action,
      req(
        "/s",
        "POST",
        JSON.stringify({
          type: "publish",
          at: new Date(Date.now() + 86_400_000).toISOString(),
        })
      ),
      { itemId: U }
    );
    expect(added.status).toBe(201);
    expect(lastPermit()).toBe("edit");
    await call(job.action, req("/s", "DELETE"), { itemId: U, jobId: U });
    expect(lastPermit()).toBe("edit");
    expect(request.mock.calls.at(-1)?.[1]).toBe(
      `/api/cms/items/${U}/schedule/${U}`
    );
    expect(
      (await call(job.action, req("/s", "POST"), { itemId: U, jobId: U }))
        .status
    ).toBe(405);
  });

  test("media: edit permit, needs a file, uploads with alt", async () => {
    const noFile = new FormData();
    expect(
      (await call(media.action, req("/media", "POST", noFile))).status
    ).toBe(400);
    const form = new FormData();
    form.set("file", new File(["x"], "a.png", { type: "image/png" }));
    form.set("alt", "Alt");
    const res = await call(media.action, req("/media", "POST", form));
    expect(res.status).toBe(201);
    expect(lastPermit()).toBe("edit");
    expect(request.mock.calls.at(-1)?.[1]).toBe("/api/media");
    expect((await call(media.action, req("/media", "GET"))).status).toBe(405);
  });

  test("a rejected guard stops everything: no body read, no client call", async () => {
    guardCms.mockRejectedValue(new Response(null, { status: 403 }));
    const stream = new ReadableStream({
      pull() {
        throw new Error("body must not be read");
      },
    });
    const mk = (path: string, method: string) =>
      new Request(`https://x/rest/cms${path}`, {
        method,
        body: stream,
        duplex: "half",
      } as RequestInit);
    const cases: Array<[unknown, Request, Record<string, string>]> = [
      [items.action, mk("/items", "POST"), {}],
      [item.action, mk("/items/x", "PATCH"), { itemId: U }],
      [schedule.action, mk("/s", "POST"), { itemId: U }],
      [media.action, mk("/media", "POST"), {}],
      [collections.action, mk("/collections", "POST"), {}],
    ];
    for (const [fn, r, params] of cases) {
      guardCms.mockClear();
      expect((await call(fn, r, params)).status).toBe(403);
      expect(guardCms).toHaveBeenCalledTimes(1);
      expect(r.bodyUsed).toBe(false);
    }
    expect(request).not.toHaveBeenCalled();
  });

  test("bodies must be plain JSON objects within 2 MB, whatever content-length says", async () => {
    const send = (body: BodyInit) =>
      call(items.action, req("/items", "POST", body));
    expect((await send("{nope")).status).toBe(400);
    expect((await send("null")).status).toBe(400);
    expect((await send("[1]")).status).toBe(400);
    expect((await send("5")).status).toBe(400);
    const chunk = new Uint8Array(1_000_000);
    const stream = new ReadableStream({
      pull(controller) {
        controller.enqueue(chunk);
      },
    });
    const big = new Request("https://x/rest/cms/items", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(big.headers.get("content-length")).toBeNull();
    expect((await call(items.action, big)).status).toBe(413);
    const lying = new Request("https://x/rest/cms/items", {
      method: "POST",
      headers: { "content-length": "5" },
      body: "x".repeat(2_000_001),
    });
    expect((await call(items.action, lying)).status).toBe(413);
    expect(request).not.toHaveBeenCalled();
  });

  test("body projectId, _status, parent and cmsCollection never reach the CMS where they must not", async () => {
    await call(
      item.action,
      req(
        `/items/${U}?mode=draft`,
        "PATCH",
        JSON.stringify({
          name: "A",
          projectId: "evil",
          _status: "published",
          parent: "x",
          cmsCollection: OTHER,
        })
      ),
      { itemId: U }
    );
    expect(request.mock.calls.at(-1)?.[2].json).toEqual({ name: "A" });
    await call(
      collections.action,
      req(
        "/collections",
        "POST",
        JSON.stringify({ name: "N", fields: [], projectId: "evil" })
      )
    );
    expect(request.mock.calls.at(-1)?.[2].json).toEqual({
      name: "N",
      fields: [],
      projectId: P,
    });
  });

  test("schedule POST validates type, date and locale", async () => {
    const post = (body: unknown) =>
      call(schedule.action, req("/s", "POST", JSON.stringify(body)), {
        itemId: U,
      });
    const bad = await post({
      type: "nope",
      at: "2020-01-01T00:00:00Z",
      locale: "de",
    });
    expect(bad.status).toBe(400);
    const payload = (await bad.json()) as { errors: Array<{ path: string }> };
    expect(payload.errors.map((e) => e.path)).toEqual(["type", "at", "locale"]);
    expect((await post({ type: "publish", at: "garbage" })).status).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });

  test("media rejects non-images, long alt and oversized files", async () => {
    const upload = (file: File, alt = "") => {
      const form = new FormData();
      form.set("file", file);
      form.set("alt", alt);
      return call(media.action, req("/media", "POST", form));
    };
    expect(
      (await upload(new File(["x"], "a.svg", { type: "image/svg+xml" }))).status
    ).toBe(400);
    expect(
      (
        await upload(
          new File(["x"], "a.png", { type: "image/png" }),
          "a".repeat(501)
        )
      ).status
    ).toBe(400);
    expect(
      (
        await upload(
          new File([new Uint8Array(20_000_001)], "a.png", { type: "image/png" })
        )
      ).status
    ).toBe(413);
    expect(request).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  convertScalar,
  MAX_BATCH_TOKENS,
  MAX_VALUE_TOKENS,
  importRows,
  parseImportRequest,
  type ImportCollection,
} from "./cms-import.server";

const P = "11111111-2222-4333-8444-555555555555";
const COL = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const AUTHORS = "cccccccc-bbbb-4ccc-8ddd-eeeeeeeeeeee";

const collection: ImportCollection = {
  id: COL,
  fields: [
    { id: "title", key: "title", type: "plainText", localized: true },
    { id: "count", key: "count", type: "number" },
    { id: "kind", key: "kind", type: "option", options: ["Press", "Report"] },
    { id: "cover", key: "cover", type: "image", localized: true },
    {
      id: "author",
      key: "author",
      type: "reference",
      refCollectionId: AUTHORS,
    },
    {
      id: "tags",
      key: "tags",
      type: "multiReference",
      refCollectionId: AUTHORS,
    },
    { id: "when", key: "when", type: "date" },
    { id: "old", key: "old", type: "plainText", archived: true },
  ],
};

type Call = { path: string; init: Record<string, unknown> };
let calls: Call[];
const request = vi.fn();
const fetchImage = vi.fn();

beforeEach(() => {
  calls = [];
  request.mockReset();
  fetchImage.mockReset();
  fetchImage.mockResolvedValue({
    ok: true,
    file: new File([new Uint8Array(1)], "a.png", { type: "image/png" }),
  });
  request.mockImplementation(
    async (_p: string, path: string, init: Record<string, unknown> = {}) => {
      calls.push({ path, init });
      const query = (init.query ?? {}) as Record<string, string>;
      if (path === "/api/cmsItems" && init.method === undefined) {
        if (query["where[cmsCollection][equals]"] === AUTHORS) {
          return {
            ok: true,
            status: 200,
            data: {
              docs: [
                { id: "author-anna", slug: "anna" },
                { id: "author-bo", slug: "bo" },
              ],
            },
          };
        }
        return {
          ok: true,
          status: 200,
          data: {
            docs: [
              {
                id: "item-old",
                slug: "existing",
                localizedData: { title: "Gammal", keep: "x" },
                sharedData: { count: 1, kind: "Press" },
              },
            ],
          },
        };
      }
      if (path === "/api/media")
        return { ok: true, status: 201, data: { doc: { id: "media-1" } } };
      if (path === "/api/cmsItems" && init.method === "POST")
        return { ok: true, status: 201, data: { doc: { id: "item-new" } } };
      if (path.startsWith("/api/cmsItems/") && init.method === "PATCH")
        return { ok: true, status: 200, data: { doc: { id: "item-old" } } };
      return { ok: false, status: 500, message: "unexpected", errors: [] };
    }
  );
});

const deps = () => ({ client: { request } as never, projectId: P, fetchImage });

describe("parseImportRequest", () => {
  test("accepts a valid body", () => {
    expect(
      parseImportRequest({
        locale: "en",
        rows: [{ name: "A", slug: "a", values: { x: "1" } }],
      })
    ).toEqual({
      ok: true,
      locale: "en",
      rows: [{ name: "A", slug: "a", values: { x: "1" } }],
      imageHosts: [],
    });
  });
  test("lowercases and returns image hosts", () => {
    const result = parseImportRequest({
      locale: "sv",
      rows: [{ name: "A", slug: "a", values: {} }],
      imageHosts: ["WWW.Senzime.com"],
    });
    expect(result).toMatchObject({ ok: true, imageHosts: ["www.senzime.com"] });
  });
  test.each([
    [["a.se", "b.se", "c.se", "d.se", "e.se", "f.se"]],
    [["10.0.0.1"]],
    [["localhost"]],
    [["intra.local"]],
    [["a.b:8443"]],
    [["https://x.se"]],
    [[42]],
    ["a.se"],
  ])("rejects image hosts %j", (imageHosts) => {
    const result = parseImportRequest({
      locale: "sv",
      rows: [{ name: "A", slug: "a", values: {} }],
      imageHosts,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/^Invalid image host/);
  });
  test.each([
    [{ locale: "de", rows: [] }, "locale"],
    [{ locale: "sv", rows: [] }, "rows"],
    [
      {
        locale: "sv",
        rows: Array.from({ length: 26 }, () => ({
          name: "a",
          slug: "a",
          values: {},
        })),
      },
      "rows",
    ],
    [{ locale: "sv", rows: [{ name: "", slug: "a", values: {} }] }, "name"],
    [{ locale: "sv", rows: [{ name: "a", slug: "A B", values: {} }] }, "slug"],
    [
      { locale: "sv", rows: [{ name: "a", slug: "a", values: { x: 1 } }] },
      "values",
    ],
  ])("rejects %j", (body, word) => {
    const result = parseImportRequest(body);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain(word);
  });
});

describe("convertScalar", () => {
  const f = (type: string, extra = {}) => ({
    id: "x",
    key: "x",
    type,
    ...extra,
  });
  test.each([
    [f("plainText"), " hi ", "hi"],
    [f("richText"), "<p>a</p>", "<p>a</p>"],
    [f("number"), "2.5", 2.5],
    [f("switch"), "TRUE", true],
    [f("switch"), "false", false],
    [f("option", { options: ["Press"] }), "press", "Press"],
    [f("link"), "https://a.se", { url: "https://a.se" }],
    [
      f("date"),
      "Tue Feb 20 2024 00:00:00 GMT+0000 (Coordinated Universal Time)",
      "2024-02-20T00:00:00.000Z",
    ],
  ])("%j %j", (field, raw, value) => {
    expect(convertScalar(field, raw)).toEqual({ value });
  });
  test("bad values give warnings, empty gives nothing", () => {
    expect(convertScalar(f("number"), "abc").warning).toContain("x");
    expect(
      convertScalar(f("option", { options: ["A"] }), "B").warning
    ).toContain("options");
    expect(
      convertScalar(f("link"), "javascript:alert(1)").warning
    ).toBeDefined();
    expect(convertScalar(f("number"), "  ")).toEqual({});
  });
});

describe("importRows", () => {
  test("creates new items as drafts, with images and references", async () => {
    const result = await importRows(deps(), {
      collection,
      locale: "sv",
      rows: [
        {
          name: "Ny",
          slug: "ny",
          values: {
            title: "Titel",
            count: "3",
            kind: "Report",
            cover:
              "https://cdn.prod.website-files.com/a.png; https://cdn.prod.website-files.com/b.png",
            author: "Anna",
            tags: "anna; bo; nobody",
            when: "2024-02-20",
          },
        },
      ],
    });
    expect(result).toEqual({
      ok: true,
      results: [
        {
          slug: "ny",
          status: "created",
          id: "item-new",
          warnings: ['tags: no item with slug "nobody"'],
        },
      ],
    });
    expect(fetchImage).toHaveBeenCalledWith(
      "https://cdn.prod.website-files.com/a.png"
    );
    const create = calls.find(
      (c) => c.init.method === "POST" && c.path === "/api/cmsItems"
    )!;
    expect(create.init.query).toMatchObject({ draft: true, locale: "sv" });
    expect(create.init.json).toEqual({
      cmsCollection: COL,
      name: "Ny",
      slug: "ny",
      localizedData: { title: "Titel", cover: "media-1" },
      sharedData: {
        count: 3,
        kind: "Report",
        author: "author-anna",
        tags: ["author-anna", "author-bo"],
        when: "2024-02-20T00:00:00.000Z",
      },
    });
  });

  test("updates an existing item: merges, keeps current values when a cell is empty", async () => {
    const result = await importRows(deps(), {
      collection,
      locale: "en",
      rows: [{ name: "Old one", slug: "existing", values: { title: "Title" } }],
    });
    expect(result.ok && result.results[0]).toMatchObject({
      status: "updated",
      id: "item-old",
    });
    const lookup = calls.find(
      (c) =>
        c.path === "/api/cmsItems" &&
        c.init.method === undefined &&
        (c.init.query as Record<string, unknown>)[
          "where[cmsCollection][equals]"
        ] === COL
    )!;
    expect(lookup.init.query).toMatchObject({
      "where[slug][in]": "existing",
      draft: true,
      locale: "en",
      "fallback-locale": "none",
    });
    const patch = calls.find((c) => c.init.method === "PATCH")!;
    expect(patch.path).toBe("/api/cmsItems/item-old");
    expect(patch.init.query).toMatchObject({ draft: true, locale: "en" });
    expect(patch.init.json).toEqual({
      name: "Old one",
      localizedData: { title: "Title", keep: "x" },
      sharedData: { count: 1, kind: "Press" },
    });
  });

  test("a failed image is a warning and the field stays empty", async () => {
    fetchImage.mockResolvedValueOnce({
      ok: false,
      reason: "Image host resolves to a private address",
    });
    const result = await importRows(deps(), {
      collection,
      locale: "sv",
      rows: [
        {
          name: "X",
          slug: "x",
          values: { cover: "https://cdn.prod.website-files.com/a.png" },
        },
      ],
    });
    expect(result.ok && result.results[0]!.warnings).toEqual([
      "cover: Image host resolves to a private address",
    ]);
    const create = calls.find(
      (c) => c.init.method === "POST" && c.path === "/api/cmsItems"
    )!;
    expect(create.init.json).toMatchObject({ localizedData: {} });
  });

  test("the same image url is uploaded once per batch", async () => {
    const url = "https://cdn.prod.website-files.com/same.png";
    await importRows(deps(), {
      collection,
      locale: "sv",
      rows: [
        { name: "A", slug: "a", values: { cover: url } },
        { name: "B", slug: "b", values: { cover: url } },
      ],
    });
    expect(fetchImage).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.path === "/api/media")).toHaveLength(1);
  });

  test("unknown and archived field ids are warnings", async () => {
    const result = await importRows(deps(), {
      collection,
      locale: "sv",
      rows: [{ name: "A", slug: "a", values: { nope: "1", old: "2" } }],
    });
    expect(result.ok && result.results[0]!.warnings).toEqual([
      "Unknown field nope",
      "Unknown field old",
    ]);
  });

  test("a CMS error on one row fails that row only", async () => {
    request.mockImplementationOnce(async () => ({
      ok: true,
      status: 200,
      data: { docs: [] },
    }));
    request.mockImplementationOnce(async () => ({
      ok: false,
      status: 400,
      message: "Invalid",
      errors: [
        {
          path: "slug",
          message: "This slug is already used in the collection",
        },
      ],
    }));
    const result = await importRows(deps(), {
      collection,
      locale: "sv",
      rows: [{ name: "A", slug: "a", values: {} }],
    });
    expect(result.ok && result.results[0]).toEqual({
      slug: "a",
      status: "failed",
      warnings: [],
      error: "slug: This slug is already used in the collection",
    });
  });

  test("a failed lookup fails the whole batch", async () => {
    request.mockImplementationOnce(async () => ({
      ok: false,
      status: 503,
      message: "CMS is unavailable",
      errors: [],
    }));
    expect(
      await importRows(deps(), {
        collection,
        locale: "sv",
        rows: [{ name: "A", slug: "a", values: {} }],
      })
    ).toEqual({
      ok: false,
      status: 503,
      message: "CMS is unavailable",
    });
  });
});

describe("import bounds", () => {
  const row = (slug: string, values: Record<string, string> = {}) => ({
    name: slug,
    slug,
    values,
  });
  const tokens = (n: number) =>
    Array.from({ length: n }, (_, i) => `a${i}`).join(";");
  test("parse does not count tokens", () => {
    expect(
      parseImportRequest({
        locale: "sv",
        rows: [row("a", { x: tokens(MAX_VALUE_TOKENS + 50) })],
      }).ok
    ).toBe(true);
  });
  test("richText with 150 &nbsp; imports fine", async () => {
    const rich = {
      ...collection,
      fields: [
        ...collection.fields,
        { id: "body", key: "body", type: "richText" },
      ],
    };
    const result = await importRows(deps(), {
      collection: rich,
      locale: "sv",
      rows: [row("a", { body: "<p>" + "x&nbsp;".repeat(150) + "</p>" })],
    });
    expect(result.ok && result.results[0]!.status).toBe("created");
  });
  test("a reference cell over the limit is refused before any call", async () => {
    const result = await importRows(deps(), {
      collection,
      locale: "sv",
      rows: [row("a", { tags: tokens(MAX_VALUE_TOKENS + 1) })],
    });
    expect(result.ok === false && result.status).toBe(400);
    expect(result.ok === false && result.message).toContain(
      String(MAX_VALUE_TOKENS)
    );
    expect(request).not.toHaveBeenCalled();
  });
  test("reference cells over the batch limit are refused", async () => {
    const rows = Array.from({ length: 21 }, (_, i) =>
      row(`r${i}`, { tags: tokens(MAX_VALUE_TOKENS) })
    );
    const result = await importRows(deps(), { collection, locale: "sv", rows });
    expect(result.ok === false && result.status).toBe(400);
    expect(result.ok === false && result.message).toContain(
      String(MAX_BATCH_TOKENS)
    );
    expect(request).not.toHaveBeenCalled();
  });
  test("rejects duplicate slugs", () => {
    const r = parseImportRequest({ locale: "sv", rows: [row("a"), row("a")] });
    expect(r).toEqual({ ok: false, message: "Duplicate slug in batch: a" });
  });
  test("refuses /\\evil.com and //evil.com links", () => {
    expect(
      convertScalar({ key: "l", type: "link" }, "/\\evil.com").warning
    ).toBeDefined();
    expect(
      convertScalar({ key: "l", type: "link" }, "//evil.com").warning
    ).toBeDefined();
    expect(convertScalar({ key: "l", type: "link" }, "/ok")).toEqual({
      value: { url: "/ok" },
    });
  });
  test("more than 10 rows with images is refused before any call", async () => {
    const rows = Array.from({ length: 11 }, (_, i) =>
      row(`r${i}`, { cover: "https://cdn.prod.website-files.com/a.png" })
    );
    expect(
      await importRows(deps(), { collection, locale: "sv", rows })
    ).toEqual({
      ok: false,
      status: 400,
      message: "At most 10 rows with images per batch",
    });
    expect(request).not.toHaveBeenCalled();
  });
});

describe("importRows more cases", () => {
  test("row 1 failing does not stop row 2", async () => {
    let posts = 0;
    request.mockImplementation(
      async (_p: string, path: string, init: Record<string, unknown> = {}) => {
        if (path === "/api/cmsItems" && init.method === undefined)
          return { ok: true, status: 200, data: { docs: [] } };
        if (path === "/api/cmsItems" && init.method === "POST") {
          posts += 1;
          return posts === 1
            ? {
                ok: false,
                status: 400,
                message: "Invalid",
                errors: [{ path: "slug", message: "taken" }],
              }
            : { ok: true, status: 201, data: { doc: { id: "item-2" } } };
        }
        return { ok: false, status: 500, message: "unexpected", errors: [] };
      }
    );
    const result = await importRows(deps(), {
      collection,
      locale: "sv",
      rows: [
        { name: "A", slug: "a", values: {} },
        { name: "B", slug: "b", values: {} },
      ],
    });
    expect(result.ok && result.results.map((r) => r.status)).toEqual([
      "failed",
      "created",
    ]);
  });

  test("multiReference dedupes repeated slugs", async () => {
    await importRows(deps(), {
      collection,
      locale: "sv",
      rows: [
        { name: "A", slug: "a", values: { tags: "anna; Anna; bo; anna" } },
      ],
    });
    const create = calls.find(
      (c) => c.init.method === "POST" && c.path === "/api/cmsItems"
    )!;
    expect(
      (create.init.json as { sharedData: Record<string, unknown> }).sharedData
        .tags
    ).toEqual(["author-anna", "author-bo"]);
  });

  test("en import overwrites a shared field when the cell is non-empty", async () => {
    await importRows(deps(), {
      collection,
      locale: "en",
      rows: [{ name: "O", slug: "existing", values: { count: "9" } }],
    });
    const patch = calls.find((c) => c.init.method === "PATCH")!;
    expect(
      (patch.init.json as { sharedData: Record<string, unknown> }).sharedData
    ).toEqual({ count: 9, kind: "Press" });
  });

  test("a lookup failing with 400 is reported as 502", async () => {
    request.mockImplementationOnce(async () => ({
      ok: false,
      status: 400,
      message: "bad",
      errors: [],
    }));
    expect(
      await importRows(deps(), {
        collection,
        locale: "sv",
        rows: [{ name: "A", slug: "a", values: {} }],
      })
    ).toEqual({
      ok: false,
      status: 502,
      message: "bad",
    });
  });
});

import { describe, expect, test, vi } from "vitest";
import {
  checkedLookupWith,
  fetchImportImage,
  isPublicAddress,
  type ImageFetchDeps,
} from "./cms-image-fetch.server";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const URL_OK = "https://cdn.prod.website-files.com/site/img.png";

const deps = (over: Partial<ImageFetchDeps> = {}): ImageFetchDeps => ({
  lookup: vi.fn(async () => [{ address: "151.101.1.1" }]),
  fetch: vi.fn(
    async () =>
      new Response(PNG, {
        status: 200,
        headers: { "content-type": "image/png" },
      })
  ) as unknown as typeof fetch,
  ...over,
});

describe("isPublicAddress", () => {
  test.each([
    ["8.8.8.8", true],
    ["151.101.1.1", true],
    ["10.0.0.1", false],
    ["127.0.0.1", false],
    ["169.254.169.254", false],
    ["172.16.5.4", false],
    ["192.168.1.1", false],
    ["100.64.0.1", false],
    ["0.0.0.0", false],
    ["224.0.0.1", false],
    ["::1", false],
    ["fe80::1", false],
    ["fd00::1", false],
    ["::ffff:127.0.0.1", false],
    ["2606:4700::1111", true],
    ["nonsense", false],
    ["::127.0.0.1", false],
    ["64:ff9b::a9fe:a9fe", false],
    ["2002:a9fe:a9fe::", false],
    ["::ffff:0:127.0.0.1", false],
    ["::ffff:7f00:1", false],
    ["::ffff:a9fe:a9fe", false],
    ["0:0:0:0:0:0:0:1", false],
    ["fec0::1", false],
    ["198.51.100.1", false],
    ["203.0.113.1", false],
    ["240.0.0.1", false],
  ])("%s → %s", (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });
});

describe("checkedLookupWith", () => {
  const run = (
    answers: Array<{ address: string; family: number }>,
    all: boolean
  ) =>
    new Promise<{ err: unknown; result: unknown; family?: number }>(
      (resolve) => {
        const lookup = checkedLookupWith(async () => answers);
        lookup("cdn.prod.website-files.com", { all }, (err, result, family) =>
          resolve({ err, result, family })
        );
      }
    );

  test("passes public answers through, in both callback forms", async () => {
    const answers = [{ address: "151.101.1.1", family: 4 }];
    expect(await run(answers, true)).toMatchObject({
      err: null,
      result: answers,
    });
    expect(await run(answers, false)).toEqual({
      err: null,
      result: "151.101.1.1",
      family: 4,
    });
  });

  test("errors when any answer is not public", async () => {
    const answers = [
      { address: "151.101.1.1", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];
    for (const all of [true, false]) {
      const { err } = await run(answers, all);
      expect(err).toBeInstanceOf(Error);
    }
  });

  test("errors on an empty answer or a resolver failure", async () => {
    expect((await run([], true)).err).toBeInstanceOf(Error);
    const lookup = checkedLookupWith(async () => {
      throw new Error("ENOTFOUND");
    });
    const err = await new Promise((resolve) =>
      lookup("x", {}, (e) => resolve(e))
    );
    expect(err).toBeInstanceOf(Error);
  });
});

describe("fetchImportImage", () => {
  test("fetches an allowlisted image into a File", async () => {
    const d = deps();
    const result = await fetchImportImage(URL_OK, d);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.file.type).toBe("image/png");
      expect(result.file.name).toBe("img.png");
      expect(result.file.size).toBe(PNG.byteLength);
    }
    const init = (d.fetch as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0]![1];
    expect(init).toMatchObject({ redirect: "manual", credentials: "omit" });
  });

  test.each([
    "http://cdn.prod.website-files.com/a.png",
    "https://evil.example/a.png",
    "https://cdn.prod.website-files.com:8443/a.png",
    "https://user:pw@cdn.prod.website-files.com/a.png",
    "not a url",
  ])("refuses %s without fetching", async (url) => {
    const d = deps();
    expect((await fetchImportImage(url, d)).ok).toBe(false);
    expect(d.fetch).not.toHaveBeenCalled();
  });

  test("refuses a host that resolves to a private address", async () => {
    const d = deps({
      lookup: vi.fn(async () => [
        { address: "151.101.1.1" },
        { address: "10.0.0.5" },
      ]),
    });
    expect(await fetchImportImage(URL_OK, d)).toEqual({
      ok: false,
      reason: "Image host resolves to a private address",
    });
    expect(d.fetch).not.toHaveBeenCalled();
  });

  test("follows a redirect to another allowlisted host, refuses others", async () => {
    const hop = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 301,
          headers: { location: "https://assets.website-files.com/b.png" },
        })
      )
      .mockResolvedValueOnce(
        new Response(PNG, {
          status: 200,
          headers: { "content-type": "image/png" },
        })
      );
    expect(
      (
        await fetchImportImage(
          URL_OK,
          deps({ fetch: hop as unknown as typeof fetch })
        )
      ).ok
    ).toBe(true);

    const bad = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "https://169.254.169.254/latest" },
      })
    );
    expect(
      await fetchImportImage(
        URL_OK,
        deps({ fetch: bad as unknown as typeof fetch })
      )
    ).toEqual({ ok: false, reason: "Redirect to a host that isn't allowed" });

    const loop = vi
      .fn()
      .mockImplementation(
        async () =>
          new Response(null, { status: 302, headers: { location: URL_OK } })
      );
    expect(
      await fetchImportImage(
        URL_OK,
        deps({ fetch: loop as unknown as typeof fetch })
      )
    ).toEqual({ ok: false, reason: "Too many redirects" });
  });

  test("refuses non-images, errors and oversize bodies", async () => {
    const html = vi.fn().mockResolvedValue(
      new Response("<html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      })
    );
    expect(
      (
        await fetchImportImage(
          URL_OK,
          deps({ fetch: html as unknown as typeof fetch })
        )
      ).ok
    ).toBe(false);

    const missing = vi
      .fn()
      .mockResolvedValue(new Response("", { status: 404 }));
    expect(
      await fetchImportImage(
        URL_OK,
        deps({ fetch: missing as unknown as typeof fetch })
      )
    ).toEqual({ ok: false, reason: "Image download failed (404)" });

    const big = vi.fn().mockResolvedValue(
      new Response(new Uint8Array(100), {
        status: 200,
        headers: { "content-type": "image/png" },
      })
    );
    expect(
      await fetchImportImage(
        URL_OK,
        deps({ fetch: big as unknown as typeof fetch }),
        { maxBytes: 50, timeoutMs: 1000 }
      )
    ).toEqual({ ok: false, reason: "Image is larger than the limit" });
  });

  test("a timeout or network error is a failed result, not a throw", async () => {
    const boom = vi.fn().mockRejectedValue(new Error("aborted"));
    expect(
      await fetchImportImage(
        URL_OK,
        deps({ fetch: boom as unknown as typeof fetch })
      )
    ).toEqual({ ok: false, reason: "Image download failed" });
  });
  describe("extra hosts", () => {
    const EXTRA = "https://www.senzime.com/sites/default/files/img/a.jpg";
    const REASON =
      "Only images from Webflow's CDN or the listed hosts are imported";

    test("fetches from a listed host, refuses it when unlisted", async () => {
      const ok = await fetchImportImage(
        EXTRA,
        deps(),
        undefined,
        new Set(["www.senzime.com"])
      );
      expect(ok.ok).toBe(true);
      const d = deps();
      expect(await fetchImportImage(EXTRA, d)).toEqual({
        ok: false,
        reason: REASON,
      });
      expect(d.fetch).not.toHaveBeenCalled();
    });

    test("a listed host that resolves privately is still refused", async () => {
      const d = deps({ lookup: vi.fn(async () => [{ address: "10.0.0.5" }]) });
      expect(
        await fetchImportImage(
          EXTRA,
          d,
          undefined,
          new Set(["www.senzime.com"])
        )
      ).toEqual({
        ok: false,
        reason: "Image host resolves to a private address",
      });
      expect(d.fetch).not.toHaveBeenCalled();
    });

    test("a redirect from a listed host to an unlisted host is refused", async () => {
      const hop = vi.fn().mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: "https://other.example.com/b.jpg" },
        })
      );
      expect(
        await fetchImportImage(
          EXTRA,
          deps({ fetch: hop as unknown as typeof fetch }),
          undefined,
          new Set(["www.senzime.com"])
        )
      ).toEqual({ ok: false, reason: "Redirect to a host that isn't allowed" });
    });
  });

  test("does not resolve refused urls", async () => {
    const d = deps();
    await fetchImportImage("https://evil.example/a.png", d);
    expect(d.lookup).not.toHaveBeenCalled();
  });

  test("passes the abort signal to fetch", async () => {
    const d = deps();
    await fetchImportImage(URL_OK, d);
    const init = (d.fetch as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0]![1];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  test("rejects on content-length before reading the body", async () => {
    let pulled = false;
    const body = new ReadableStream(
      {
        pull(controller) {
          pulled = true;
          controller.enqueue(PNG);
          controller.close();
        },
      },
      { highWaterMark: 0 }
    );
    const f = vi.fn().mockResolvedValue(
      new Response(body, {
        status: 200,
        headers: { "content-type": "image/png", "content-length": "1000" },
      })
    );
    expect(
      await fetchImportImage(
        URL_OK,
        deps({ fetch: f as unknown as typeof fetch }),
        { maxBytes: 50, timeoutMs: 1000 }
      )
    ).toEqual({ ok: false, reason: "Image is larger than the limit" });
    expect(pulled).toBe(false);
  });

  test("resolves a relative redirect against the current url", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: "/b/c.png" } })
      )
      .mockResolvedValueOnce(
        new Response(PNG, {
          status: 200,
          headers: { "content-type": "image/png" },
        })
      );
    const result = await fetchImportImage(
      URL_OK,
      deps({ fetch: f as unknown as typeof fetch })
    );
    expect(result.ok).toBe(true);
    expect(String(f.mock.calls[1]![0])).toBe(
      "https://cdn.prod.website-files.com/b/c.png"
    );
  });

  test("allows exactly 3 redirects, refuses a loop after 4 fetches", async () => {
    const redirect = () =>
      new Response(null, { status: 302, headers: { location: URL_OK } });
    const ok = new Response(PNG, {
      status: 200,
      headers: { "content-type": "image/png" },
    });
    const three = vi
      .fn()
      .mockResolvedValueOnce(redirect())
      .mockResolvedValueOnce(redirect())
      .mockResolvedValueOnce(redirect())
      .mockResolvedValueOnce(ok);
    expect(
      (
        await fetchImportImage(
          URL_OK,
          deps({ fetch: three as unknown as typeof fetch })
        )
      ).ok
    ).toBe(true);
    expect(three).toHaveBeenCalledTimes(4);

    const loop = vi.fn().mockImplementation(async () => redirect());
    expect(
      await fetchImportImage(
        URL_OK,
        deps({ fetch: loop as unknown as typeof fetch })
      )
    ).toEqual({ ok: false, reason: "Too many redirects" });
    expect(loop).toHaveBeenCalledTimes(4);
  });

  test("an empty body is a failure", async () => {
    for (const body of [new Uint8Array(0), null]) {
      const f = vi.fn().mockResolvedValue(
        new Response(body, {
          status: 200,
          headers: { "content-type": "image/png" },
        })
      );
      expect(
        await fetchImportImage(
          URL_OK,
          deps({ fetch: f as unknown as typeof fetch })
        )
      ).toEqual({ ok: false, reason: "Image is empty" });
    }
  });

  test("a malformed percent-encoding falls back to a default name", async () => {
    const result = await fetchImportImage(
      "https://cdn.prod.website-files.com/site/%E0%A4%A.png",
      deps()
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.file.name).toBe("image.png");
  });

  test("the timeout covers DNS lookups", async () => {
    const d = deps({
      lookup: vi.fn(() => new Promise<Array<{ address: string }>>(() => {})),
    });
    expect(
      await fetchImportImage(URL_OK, d, { maxBytes: 1000, timeoutMs: 20 })
    ).toMatchObject({ ok: false });
    expect(d.fetch).not.toHaveBeenCalled();
  });
});

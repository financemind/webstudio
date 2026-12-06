import { describe, expect, test, vi } from "vitest";
import {
  fetchWebflowImage,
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
  ])("%s → %s", (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });
});

describe("fetchWebflowImage", () => {
  test("fetches an allowlisted image into a File", async () => {
    const d = deps();
    const result = await fetchWebflowImage(URL_OK, d);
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
    expect((await fetchWebflowImage(url, d)).ok).toBe(false);
    expect(d.fetch).not.toHaveBeenCalled();
  });

  test("refuses a host that resolves to a private address", async () => {
    const d = deps({
      lookup: vi.fn(async () => [
        { address: "151.101.1.1" },
        { address: "10.0.0.5" },
      ]),
    });
    expect(await fetchWebflowImage(URL_OK, d)).toEqual({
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
        await fetchWebflowImage(
          URL_OK,
          deps({ fetch: hop as unknown as typeof fetch })
        )
      ).ok
    ).toBe(true);

    const bad = vi
      .fn()
      .mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: "https://169.254.169.254/latest" },
        })
      );
    expect(
      await fetchWebflowImage(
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
      await fetchWebflowImage(
        URL_OK,
        deps({ fetch: loop as unknown as typeof fetch })
      )
    ).toEqual({ ok: false, reason: "Too many redirects" });
  });

  test("refuses non-images, errors and oversize bodies", async () => {
    const html = vi
      .fn()
      .mockResolvedValue(
        new Response("<html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        })
      );
    expect(
      (
        await fetchWebflowImage(
          URL_OK,
          deps({ fetch: html as unknown as typeof fetch })
        )
      ).ok
    ).toBe(false);

    const missing = vi
      .fn()
      .mockResolvedValue(new Response("", { status: 404 }));
    expect(
      await fetchWebflowImage(
        URL_OK,
        deps({ fetch: missing as unknown as typeof fetch })
      )
    ).toEqual({ ok: false, reason: "Image download failed (404)" });

    const big = vi
      .fn()
      .mockResolvedValue(
        new Response(new Uint8Array(100), {
          status: 200,
          headers: { "content-type": "image/png" },
        })
      );
    expect(
      await fetchWebflowImage(
        URL_OK,
        deps({ fetch: big as unknown as typeof fetch }),
        { maxBytes: 50, timeoutMs: 1000 }
      )
    ).toEqual({ ok: false, reason: "Image is larger than the limit" });
  });

  test("a timeout or network error is a failed result, not a throw", async () => {
    const boom = vi.fn().mockRejectedValue(new Error("aborted"));
    expect(
      await fetchWebflowImage(
        URL_OK,
        deps({ fetch: boom as unknown as typeof fetch })
      )
    ).toEqual({ ok: false, reason: "Image download failed" });
  });
});

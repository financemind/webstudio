import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { WEBFLOW_IMAGE_HOSTS } from "./webflow";

export type ImageFetchResult =
  | { ok: true; file: File }
  | { ok: false; reason: string };

export type ImageFetchDeps = {
  fetch: typeof fetch;
  lookup: (hostname: string) => Promise<Array<{ address: string }>>;
};

const defaultDeps: ImageFetchDeps = {
  fetch: (...args) => globalThis.fetch(...args),
  lookup: (hostname) => dnsLookup(hostname, { all: true, verbatim: true }),
};

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);
const MAX_REDIRECTS = 3;

const ipv4Public = (address: string) => {
  const [a, b] = address.split(".").map(Number) as [number, number];
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
  if (a === 169 && b === 254) return false; // link-local, cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a >= 224) return false; // multicast and reserved
  return true;
};

export const isPublicAddress = (address: string): boolean => {
  const version = isIP(address);
  if (version === 4) {
    return ipv4Public(address);
  }
  if (version !== 6) {
    return false;
  }
  const lower = address.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped !== null) {
    return ipv4Public(mapped[1]!);
  }
  if (lower === "::" || lower === "::1") return false;
  if (/^f[cd]/.test(lower)) return false; // unique local fc00::/7
  if (/^fe[89ab]/.test(lower)) return false; // link-local fe80::/10
  if (lower.startsWith("ff")) return false; // multicast
  return true;
};

/** Returns a reason the URL may not be fetched, or undefined when it may. */
const refuseUrl = async (
  url: URL,
  deps: ImageFetchDeps
): Promise<string | undefined> => {
  if (
    url.protocol !== "https:" ||
    (url.port !== "" && url.port !== "443") ||
    url.username !== "" ||
    url.password !== "" ||
    WEBFLOW_IMAGE_HOSTS.has(url.hostname.toLowerCase()) === false
  ) {
    return "Only Webflow CDN images over https are imported";
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await deps.lookup(url.hostname);
  } catch {
    return "Image host not found";
  }
  if (
    addresses.length === 0 ||
    addresses.some(({ address }) => isPublicAddress(address) === false)
  ) {
    return "Image host resolves to a private address";
  }
};

const fileName = (url: URL, type: string) => {
  const last = decodeURIComponent(url.pathname.split("/").pop() ?? "");
  const safe = last.replace(/[^A-Za-z0-9._-]/g, "_").slice(-100);
  return safe || `image.${type.split("/")[1]}`;
};

export const fetchWebflowImage = async (
  input: string,
  deps: ImageFetchDeps = defaultDeps,
  limits = { maxBytes: 20_000_000, timeoutMs: 20_000 }
): Promise<ImageFetchResult> => {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: "Not a valid image url" };
  }
  const refused = await refuseUrl(url, deps);
  if (refused !== undefined) {
    return { ok: false, reason: refused };
  }
  const signal = AbortSignal.timeout(limits.timeoutMs);
  try {
    for (let hop = 0; ; hop++) {
      const response = await deps.fetch(url, {
        redirect: "manual",
        credentials: "omit",
        headers: { accept: "image/*" },
        signal,
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        if (hop >= MAX_REDIRECTS) {
          return { ok: false, reason: "Too many redirects" };
        }
        const location = response.headers.get("location");
        let next: URL;
        try {
          next = new URL(location ?? "", url);
        } catch {
          return { ok: false, reason: "Redirect to a host that isn't allowed" };
        }
        if ((await refuseUrl(next, deps)) !== undefined) {
          return { ok: false, reason: "Redirect to a host that isn't allowed" };
        }
        url = next;
        continue;
      }
      if (response.ok === false) {
        await response.body?.cancel();
        return {
          ok: false,
          reason: `Image download failed (${response.status})`,
        };
      }
      const type = (response.headers.get("content-type") ?? "")
        .split(";")[0]!
        .trim()
        .toLowerCase();
      if (IMAGE_TYPES.has(type) === false) {
        await response.body?.cancel();
        return {
          ok: false,
          reason: "Not a jpeg, png, webp, avif or gif image",
        };
      }
      const declared = Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > limits.maxBytes) {
        await response.body?.cancel();
        return { ok: false, reason: "Image is larger than the limit" };
      }
      // fetch bodies are ArrayBuffer-backed; the annotation only satisfies File's BlobPart typing.
      const chunks: Uint8Array<ArrayBuffer>[] = [];
      let total = 0;
      const reader = response.body?.getReader();
      while (reader !== undefined) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > limits.maxBytes) {
          await reader.cancel();
          return { ok: false, reason: "Image is larger than the limit" };
        }
        chunks.push(value as Uint8Array<ArrayBuffer>);
      }
      return {
        ok: true,
        file: new File(chunks, fileName(url, type), { type }),
      };
    }
  } catch {
    return { ok: false, reason: "Image download failed" };
  }
};

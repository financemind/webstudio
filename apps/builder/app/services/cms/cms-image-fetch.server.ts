import { lookup as dnsLookup } from "node:dns";
import { lookup as dnsLookupAsync } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { WEBFLOW_IMAGE_HOSTS } from "./webflow";

export type ImageFetchResult =
  | { ok: true; file: File }
  | { ok: false; reason: string };

export type ImageFetchDeps = {
  fetch: typeof fetch;
  lookup: (hostname: string) => Promise<Array<{ address: string }>>;
};

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/gif",
]);
const MAX_REDIRECTS = 3;

// Separate lists: node matches IPv4 addresses against IPv6 rules like ::/96.
const notPublic4 = new BlockList();
const notPublic6 = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  notPublic4.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["::", 96], // IPv4-compatible
  ["::ffff:0:0", 96], // IPv4-mapped
  ["::ffff:0:0:0", 96], // IPv4-translated
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 32], // Teredo
  ["2001:db8::", 32],
  ["2002::", 16], // 6to4
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  notPublic6.addSubnet(net, prefix, "ipv6");
}

export const isPublicAddress = (address: string): boolean => {
  const version = isIP(address);
  if (version === 0) {
    return false;
  }
  return version === 4
    ? notPublic4.check(address, "ipv4") === false
    : notPublic6.check(address, "ipv6") === false;
};

type Answer = { address: string; family: number };
type LookupCallback = (
  err: Error | null,
  address?: string | Answer[],
  family?: number
) => void;

/**
 * A dns lookup for net.connect that only yields public addresses, so the
 * address that was checked is the address that is connected to.
 */
export const checkedLookupWith =
  (resolve: (hostname: string) => Promise<Answer[]>) =>
  (hostname: string, options: { all?: boolean }, callback: LookupCallback) => {
    resolve(hostname).then(
      (answers) => {
        if (
          answers.length === 0 ||
          answers.some(({ address }) => isPublicAddress(address) === false)
        ) {
          callback(new Error("Host resolves to a private address"));
          return;
        }
        if (options?.all) {
          callback(null, answers);
          return;
        }
        callback(null, answers[0]!.address, answers[0]!.family);
      },
      (error) =>
        callback(error instanceof Error ? error : new Error(String(error)))
    );
  };

export const checkedLookup = checkedLookupWith((hostname) =>
  dnsLookupAsync(hostname, { all: true, verbatim: true })
);

const agent = new Agent({
  connect: { lookup: checkedLookup as unknown as typeof dnsLookup },
});

const defaultDeps: ImageFetchDeps = {
  fetch: ((input: unknown, init?: unknown) =>
    undiciFetch(input as Parameters<typeof undiciFetch>[0], {
      ...(init as Parameters<typeof undiciFetch>[1]),
      dispatcher: agent,
    })) as unknown as typeof fetch,
  lookup: (hostname) => dnsLookupAsync(hostname, { all: true, verbatim: true }),
};

const abortable = <T>(promise: Promise<T>, signal: AbortSignal) =>
  new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
    promise.then(resolve, reject);
  });

/** Returns a reason the URL may not be fetched, or undefined when it may. */
const refuseUrl = async (
  url: URL,
  deps: ImageFetchDeps,
  signal: AbortSignal,
  allowed: ReadonlySet<string>
): Promise<string | undefined> => {
  if (
    url.protocol !== "https:" ||
    (url.port !== "" && url.port !== "443") ||
    url.username !== "" ||
    url.password !== "" ||
    allowed.has(url.hostname.toLowerCase()) === false
  ) {
    return "Only images from Webflow's CDN or the listed hosts are imported";
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await abortable(deps.lookup(url.hostname), signal);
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
  let last = url.pathname.split("/").pop() ?? "";
  try {
    last = decodeURIComponent(last);
  } catch {
    last = "";
  }
  const safe = last.replace(/[^A-Za-z0-9._-]/g, "_").slice(-100);
  return safe || `image.${type.split("/")[1]}`;
};

export const fetchImportImage = async (
  input: string,
  deps: ImageFetchDeps = defaultDeps,
  limits = { maxBytes: 20_000_000, timeoutMs: 20_000 },
  extraHosts: ReadonlySet<string> = new Set()
): Promise<ImageFetchResult> => {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: "Not a valid image url" };
  }
  const allowed = new Set([...WEBFLOW_IMAGE_HOSTS, ...extraHosts]);
  const signal = AbortSignal.timeout(limits.timeoutMs);
  try {
    const refused = await refuseUrl(url, deps, signal, allowed);
    if (refused !== undefined) {
      return { ok: false, reason: refused };
    }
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
        if ((await refuseUrl(next, deps, signal, allowed)) !== undefined) {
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
      if (total === 0) {
        return { ok: false, reason: "Image is empty" };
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

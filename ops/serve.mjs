// Minimal replacement for `remix-serve` (see @remix-run/serve/dist/cli.js).
// Run from apps/builder. The only difference that matters: it sets express
// `trust proxy`, so behind Caddy request.url is https and the OAuth handoff in
// routes/oauth.ws.authorize.tsx compares matching origins.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import http from "node:http";
import https from "node:https";
import path from "node:path";

// Remix's fetch (installGlobals without nativeFetch) is node-fetch based: it
// sends `Connection: close` and uses Node's default agent. Since Node 19 that
// agent keeps sockets alive, and Node puts a socket back in the pool even
// after `Connection: close` when the response doesn't repeat it. PostgREST
// closes right after responding, so a query sent straight after another one
// lands on a closing socket ("socket hang up", ECONNRESET): about 2% of
// back-to-back calls, seen as random 500s on /dashboard and the builder.
// Turn keep-alive off for the default agents, as these clients expect.
// Native fetch and our undici agents are not affected.
http.globalAgent = new http.Agent({ keepAlive: false });
https.globalAgent = new https.Agent({ keepAlive: false });

const require = createRequire(path.resolve("package.json"));
// compression and morgan are dependencies of @remix-run/serve, not of the
// builder itself, so fall back to resolving them from there (no new deps).
const serveRequire = createRequire(require.resolve("@remix-run/serve/package.json"));
const optional = (name) => {
  for (const r of [require, serveRequire]) {
    try {
      return r(name);
    } catch {}
  }
  return undefined;
};

const express = require("express");
const { createRequestHandler } = require("@remix-run/express");
const { installGlobals } = require("@remix-run/node");
const compression = optional("compression");
const morgan = optional("morgan");

process.env.NODE_ENV ??= "production";

const build = await import(
  pathToFileURL(path.resolve("build/server/index.js")).href
);
installGlobals({ nativeFetch: build.future?.v3_singleFetch });

const app = express();
app.set("trust proxy", "loopback");
app.disable("x-powered-by");
if (compression) app.use(compression());
app.use(
  build.publicPath,
  express.static(build.assetsBuildDirectory, { immutable: true, maxAge: "1y" })
);
app.use(express.static("public", { maxAge: "1h" }));
if (morgan) app.use(morgan("tiny"));
app.all("*", createRequestHandler({ build, mode: process.env.NODE_ENV }));

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST;
const onListen = () =>
  console.log(`[serve] http://${host ?? "localhost"}:${port}`);
const server = host
  ? app.listen(port, host, onListen)
  : app.listen(port, onListen);
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => server.close(console.error));
}

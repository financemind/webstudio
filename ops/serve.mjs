// Minimal replacement for `remix-serve` (see @remix-run/serve/dist/cli.js).
// Run from apps/builder. The only difference that matters: it sets express
// `trust proxy`, so behind Caddy request.url is https and the OAuth handoff in
// routes/oauth.ws.authorize.tsx compares matching origins.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";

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

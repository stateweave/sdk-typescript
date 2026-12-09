import { createServer } from "node:http";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

const port = Number(process.env.PORT ?? 3000);
const webRoot = path.resolve(process.env.STATEWEAVE_LAB_WEB_DIR ?? "dist-web");
const runsDir = path.resolve(process.env.STATEWEAVE_HILLCLIMB_DIR ?? "/data/hillclimb");
const maxRunBytes = 1_000_000;
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  response.end(JSON.stringify(body));
}

async function hillclimbRuns() {
  const names = await readdir(runsDir).catch(() => []);
  const runs = [];
  for (const name of names.filter((n) => n.endsWith(".json")).sort()) {
    const file = path.join(runsDir, name);
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size > maxRunBytes) continue;
      runs.push(JSON.parse(await readFile(file, "utf8")));
    } catch {
      console.error(`Skipping unreadable Hill Climb run ${name}`);
    }
  }
  return runs;
}

async function serveStatic(pathname, response) {
  const relative = decodeURIComponent(pathname).replace(/^\/+/, "") || "index.html";
  const file = path.resolve(webRoot, relative);
  const inside = file.startsWith(webRoot + path.sep);
  const target = inside && (await stat(file).catch(() => null))?.isFile() ? file : path.join(webRoot, "index.html");
  const body = await readFile(target);
  const ext = path.extname(target);
  response.writeHead(200, {
    "content-type": types[ext] ?? "application/octet-stream",
    "cache-control": target.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff"
  });
  response.end(body);
}

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://lab");
  try {
    if (request.method !== "GET" && request.method !== "HEAD") return json(response, 405, { error: "Method not allowed" });
    if (pathname === "/api/health") return json(response, 200, { ok: true });
    if (pathname === "/api/hillclimb/runs") return json(response, 200, { runs: await hillclimbRuns() });
    if (pathname.startsWith("/api/")) return json(response, 404, { error: "Not found" });
    await serveStatic(pathname, response);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    json(response, 500, { error: "Internal error" });
  }
}).listen(port, () => console.log(`StateWeave Lab listening on :${port}`));

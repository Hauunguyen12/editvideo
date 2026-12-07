import assert from "node:assert/strict";
import path from "node:path";
import { newProject, normalize } from "../src/types/timeline";
const base = "http://127.0.0.1:3000";
async function request(route: string, method = "GET", body?: unknown) {
  return fetch(base + route, {
    method,
    headers: { "Content-Type": "application/json", Origin: base },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const probe = await request("/api/media/probe", "POST", {
  paths: [path.resolve("storage/test/visual.mp4")],
});
assert.equal(probe.status, 200);
const [{ asset }] = await probe.json();
assert.ok(asset.id);
const stream = "/api/media/stream?path=" + encodeURIComponent(asset.localPath);
for (const range of ["bytes=0-99", "bytes=-100"]) {
  const res = await fetch(base + stream, { headers: { Range: range } });
  assert.equal(res.status, 206);
  assert.equal((await res.arrayBuffer()).byteLength, 100);
}
assert.equal(
  (await fetch(base + stream, { headers: { Range: "bytes=999999999-" } }))
    .status,
  416,
);
assert.equal(
  (await fetch(base + "/api/media/stream?path=C:/Windows/win.ini")).status,
  403,
);
assert.equal(
  (
    await fetch(base + "/api/projects", {
      headers: { Origin: "https://untrusted.example" },
    })
  ).status,
  400,
);
const p = newProject();
p.title = "API smoke";
p.assets = [{ ...asset, tag: "HOOK" }];
p.clips = normalize([
  {
    id: "clip",
    assetId: asset.id,
    trackId: "V1",
    order: 0,
    sourceStart: 0,
    sourceEnd: 0.6,
    timelineStart: 0,
    speed: 1,
    volume: 1,
    transitionOut: { type: "none", duration: 0 },
  },
]);
assert.equal((await request("/api/projects", "PUT", p)).status, 200);
assert.equal(
  (await (await request("/api/projects?id=" + p.id)).json()).title,
  p.title,
);
const response = await request("/api/render", "POST", {
  project: p,
  batch: [asset.id, asset.id],
  encoder: "libx264",
});
assert.equal(response.status, 200);
const events = (await response.text())
  .split("\n\n")
  .filter((x) => x.startsWith("data: "))
  .map((x) => JSON.parse(x.slice(6)));
assert.ok(events.some((x) => x.done));
assert.ok(!events.some((x) => x.error), JSON.stringify(events));
const files = events.filter((x) => x.file);
assert.equal(files.length, 2);
for (const file of files) {
  const dl = await fetch(base + file.url);
  assert.equal(dl.status, 200);
  assert.ok((await dl.arrayBuffer()).byteLength > 1000);
}
assert.equal((await request("/api/projects?id=" + p.id, "DELETE")).status, 200);
console.log(
  "API smoke passed: persistence, range/suffix/416, path registry, origin guard, batch SSE and downloads.",
);

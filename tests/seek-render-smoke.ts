import { mkdir } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { command, probe } from "../src/server/media";
import { buildRender } from "../src/server/ffmpeg/builder";
import {
  newProject,
  normalize,
  type ProjectState,
} from "../src/types/timeline";

const dir = path.resolve("storage/test/seek-render");
await mkdir(dir, { recursive: true });
const assets = [];
for (const fps of [24, 60]) {
  const file = path.join(dir, `source-${fps}.mp4`);
  await command("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=s=180x320:r=${fps}:d=12`,
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=770:duration=12",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-g",
    "120",
    "-c:a",
    "aac",
    "-shortest",
    file,
  ]);
  assets.push(await probe(file));
}
const project = newProject();
project.assets = assets;
project.clips = normalize(
  assets.map((asset, i) => ({
    id: String(i),
    assetId: asset.id,
    trackId: "V1",
    order: i,
    sourceStart: 8.05 + i * 0.1,
    sourceEnd: 9.17 + i * 0.1,
    timelineStart: 0,
    speed: [1.35, 0.75][i],
    volume: 0.5,
    transitionOut: {
      type: i === 0 ? "fade" : "none",
      duration: i === 0 ? 0.2 : 0,
    },
  })),
  project.fps,
);
project.clips.push({
  ...project.clips[0],
  id: "voice",
  trackId: "A1",
  timelineStart: 0.1,
  transitionOut: { type: "none", duration: 0 },
});
project.texts = [
  {
    id: "text",
    text: "Kiểm tra tiếng Việt",
    start: 0.3,
    end: 1,
    font: "sans",
    fontSize: 48,
    x: 50,
    y: 50,
    color: "#ffffff",
    background: true,
    bold: true,
  },
];

async function compare(label: string, p: ProjectState) {
  const hashes = [];
  for (const seekInputs of [false, true]) {
    const output = path.join(dir, `${label}-${seekInputs}.mp4`);
    await command(
      "ffmpeg",
      buildRender(p, output, "libx264", { seekInputs }).args,
    );
    hashes.push(
      await command("ffmpeg", [
        "-v",
        "error",
        "-i",
        output,
        "-map",
        "0:v",
        "-map",
        "0:a",
        "-f",
        "framemd5",
        "-",
      ]),
    );
  }
  assert.equal(hashes[1], hashes[0], label + " decoded frames/audio differ");
  console.log(label + ": identical decoded video and audio");
}
await compare("mixed-fps-transitions-text-narration", project);
await compare("layered", {
  ...project,
  clips: [
    ...project.clips,
    {
      ...project.clips[1],
      id: "overlay",
      trackId: "V2",
      x: 60,
      y: 45,
      scale: 0.5,
      timelineStart: 0.2,
    },
  ],
  visualTracks: ["V1", "V2"],
});
await compare("free-placement", { ...project, magnetic: false });
const shiftedFile = path.join(dir, "shifted.mp4");
await command("ffmpeg", [
  "-v",
  "error",
  "-y",
  "-i",
  assets[0].localPath,
  "-c",
  "copy",
  "-output_ts_offset",
  "3",
  shiftedFile,
]);
const shifted = await probe(shiftedFile);
await compare("nonzero-source-timestamps", {
  ...project,
  assets: [shifted],
  clips: project.clips
    .filter((c) => c.trackId === "V1")
    .map((c) => ({ ...c, assetId: shifted.id })),
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newProject,
  projectDuration,
  normalize,
  clipFrames,
  TimelineClip,
} from "../src/types/timeline";
import { useTimelineStore as store } from "../src/lib/store";
import { validateProject } from "../src/server/validate";
test("hard-cut boundaries cover every output frame at 30 and 60 fps", () => {
  for (const fps of [30, 60] as const) {
    const clips = normalize(
      Array.from({ length: 15 }, (_, i): TimelineClip => ({
        id: String(i),
        assetId: "v",
        trackId: "V1",
        order: i,
        sourceStart: 0.05 + i * 0.001,
        sourceEnd: 0.87 + i * 0.017,
        timelineStart: 0,
        speed: i % 2 ? 1.35 : 1.7,
        volume: 1,
        transitionOut: { type: "none", duration: 0 },
      })),
      fps,
    );
    let cursor = 0;
    for (const c of clips) {
      assert.equal(Math.round(c.timelineStart * fps), cursor);
      assert.ok(
        Math.abs(c.timelineStart * fps - Math.round(c.timelineStart * fps)) <
          0.00001,
      );
      cursor += clipFrames(c, fps);
    }
  }
});
test("text layers save independently, update and delete with undo", () => {
  const p = newProject();
  store.getState().setProject(p);
  store.temporal.getState().clear();
  const id = store.getState().addText(0.5);
  store
    .getState()
    .updateText(id, { text: "Chào Việt Nam — 100%", x: 40, color: "#ffcc00" });
  assert.equal(
    store.getState().project.texts?.[0].text,
    "Chào Việt Nam — 100%",
  );
  validateProject(store.getState().project);
  store.getState().deleteText(id);
  assert.equal(store.getState().project.texts?.length, 0);
  store.temporal.getState().undo();
  assert.equal(store.getState().project.texts?.[0].x, 40);
  assert.equal(p.texts, undefined);
});
test("invalid text attributes cannot enter persistence or render graphs", () => {
  const p = newProject();
  p.texts = [
    {
      id: "x",
      text: "hi",
      start: 0,
      end: 2,
      x: 50,
      y: 50,
      fontSize: 64,
      color: "red:drawbox=x=1",
      font: "sans",
      background: false,
      bold: false,
    },
  ];
  assert.throws(() => validateProject(p));
});

test("text can be placed directly and layer order changes independently with undo", () => {
  store.getState().setProject(newProject());
  store.temporal.getState().clear();
  const a = store.getState().addText(1, { x: 22, y: 37 }),
    b = store.getState().addText(2, { x: 150, y: -10 });
  assert.equal(store.getState().project.texts?.[0].x, 22);
  assert.equal(store.getState().project.texts?.[1].y, 0);
  assert.equal(store.getState().project.texts?.[1].x, 100);
  store.getState().reorderText(a, b);
  assert.deepEqual(
    store.getState().project.texts?.map((t) => t.id),
    [b, a],
  );
  assert.equal(store.getState().project.texts?.[1].start, 1);
  store.temporal.getState().undo();
  assert.deepEqual(
    store.getState().project.texts?.map((t) => t.id),
    [a, b],
  );
});

test("text duplicate, split and delete are reversible without changing other layers", () => {
  store.getState().setProject(newProject());
  const a = store.getState().addText(0);
  store.getState().updateText(a, { text: "Title", x: 23 });
  store.temporal.getState().clear();
  const b = store.getState().duplicateText(a)!;
  assert.notEqual(a, b);
  assert.equal(store.getState().project.texts?.[1].x, 23);
  const c = store.getState().splitText(b, 1)!;
  assert.equal(store.getState().project.texts?.find((t) => t.id === b)?.end, 1);
  assert.equal(
    store.getState().project.texts?.find((t) => t.id === c)?.start,
    1,
  );
  assert.equal(store.getState().splitText(c, 1), null);
  store.getState().deleteText(c);
  assert.equal(store.getState().project.texts?.length, 2);
  store.temporal.getState().undo();
  assert.equal(store.getState().project.texts?.length, 3);
  assert.equal(store.getState().project.texts?.find((t) => t.id === a)?.end, 3);
});

test("text-only and extended text timelines cover the last text frame", () => {
  const p = newProject();
  store.getState().setProject(p);
  const id = store.getState().addText(2);
  assert.equal(projectDuration(store.getState().project), 5);
  store.getState().updateText(id, { end: 7.417 });
  assert.equal(projectDuration(store.getState().project), 223 / 30);
  store.getState().deleteText(id);
  assert.equal(projectDuration(store.getState().project), 1 / 30);
});

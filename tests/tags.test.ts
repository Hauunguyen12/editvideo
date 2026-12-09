import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TAGS,
  getTagColor,
  normalizeTagId,
  resolveProjectTags,
  type ProjectState,
} from "../src/types/timeline";
import { validateProject } from "../src/server/validate";
import { useTimelineStore } from "../src/lib/store";

const baseProject = (): ProjectState => ({
  id: "proj-tags",
  title: "Tag Test",
  aspectRatio: "9:16",
  fps: 30,
  autoDuckBGM: true,
  assets: [
    {
      id: "a1",
      name: "hook.mp4",
      localPath: "C:/hook.mp4",
      type: "video",
      tag: "HOOK",
      duration: 3,
    },
    {
      id: "a2",
      name: "body.mp4",
      localPath: "C:/body.mp4",
      type: "video",
      tag: "BODY",
      duration: 5,
    },
  ],
  clips: [],
});

test("resolveProjectTags keeps defaults for legacy projects and preserves unknown asset tags", () => {
  const legacy = baseProject();
  const resolved = resolveProjectTags(legacy);
  assert.equal(resolved.length, DEFAULT_TAGS.length);
  assert.equal(resolved[0].id, "HOOK");
  assert.equal(resolved[0].system, true);

  legacy.assets.push({
    id: "a3",
    name: "review.mp4",
    localPath: "C:/review.mp4",
    type: "video",
    tag: "TESTIMONIAL",
    duration: 4,
  });
  const withCustom = resolveProjectTags(legacy);
  assert.ok(withCustom.some((t) => t.id === "TESTIMONIAL"));
});

test("validateProject accepts custom tags and rejects malformed tag definitions", () => {
  const valid = baseProject();
  valid.tags = [
    ...DEFAULT_TAGS,
    { id: "DEMO", label: "DEMO", color: "#f43f5e" },
  ];
  valid.assets[1].tag = "DEMO";
  assert.doesNotThrow(() => validateProject(valid));

  const badColor = baseProject();
  badColor.tags = [{ id: "DEMO", label: "DEMO", color: "red" }];
  assert.throws(() => validateProject(badColor));

  const emptyAssetTag = baseProject();
  emptyAssetTag.assets[0].tag = "   ";
  assert.throws(() => validateProject(emptyAssetTag));
});

test("store addTag, updateTagColor, deleteTag protect HOOK and reassign deleted tags", () => {
  const store = useTimelineStore.getState();
  store.setProject(baseProject());

  const added = useTimelineStore.getState().addTag("  testimonial ", "#f43f5e");
  assert.ok(added);
  assert.equal(added.id, "TESTIMONIAL");
  assert.equal(normalizeTagId("  testimonial "), "TESTIMONIAL");
  assert.equal(useTimelineStore.getState().addTag("TESTIMONIAL", "#10b981"), null);

  useTimelineStore.getState().updateAssetTag("a2", "TESTIMONIAL");
  assert.equal(useTimelineStore.getState().project.assets[1].tag, "TESTIMONIAL");

  useTimelineStore.getState().updateTagColor("TESTIMONIAL", "#06b6d4");
  const tagsAfterColor = resolveProjectTags(useTimelineStore.getState().project);
  assert.equal(getTagColor("TESTIMONIAL", tagsAfterColor), "#06b6d4");

  // HOOK is system-protected and cannot be deleted
  useTimelineStore.getState().deleteTag("HOOK");
  assert.ok(
    resolveProjectTags(useTimelineStore.getState().project).some(
      (t) => t.id === "HOOK",
    ),
  );

  // Deleting TESTIMONIAL reassigns a2 back to BODY
  useTimelineStore.getState().deleteTag("TESTIMONIAL");
  assert.equal(useTimelineStore.getState().project.assets[1].tag, "BODY");
  assert.ok(
    !resolveProjectTags(useTimelineStore.getState().project).some(
      (t) => t.id === "TESTIMONIAL",
    ),
  );
});

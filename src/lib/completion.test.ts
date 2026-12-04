import { test } from "node:test";
import assert from "node:assert/strict";
import { courseProgress, type CompletionUnit } from "./completion";

const NOW = new Date("2026-12-03T12:00:00Z");
const live = (id: string, startsAt: string): CompletionUnit => ({
  id,
  type: "LIVE_SESSION",
  data: { startsAt },
});
const unit = (id: string, type: string, completionRule: string | null = null): CompletionUnit => ({
  id,
  type,
  completionRule,
});

// Mirrors DataPilot X / DP10 Essentials: live dates + video track + notes + cert placeholder.
const videos = ["v1", "v2", "v3"].map((id) => unit(id, "VIDEO"));
const hybrid = (lives: CompletionUnit[]) => [
  ...lives,
  ...videos,
  unit("notes", "NOTES"),
  unit("cert", "CERTIFICATE"),
];

test("hybrid: all videos done stays complete when new live dates are added", () => {
  const done = new Set(["v1", "v2", "v3", "notes", "cert"]);
  const before = courseProgress(hybrid([live("l-old", "2026-08-01T08:00")]), done, NOW);
  const after = courseProgress(
    hybrid([
      live("l1", "2026-12-04T08:00"),
      live("l2", "2026-12-11T08:00"),
      live("l3", "2026-12-18T08:00"),
      live("l4", "2026-12-28T08:00"),
    ]),
    done,
    NOW
  );
  for (const p of [before, after]) {
    assert.equal(p.mode, "hybrid");
    assert.equal(p.complete, true);
    assert.equal(p.pct, 100);
    assert.equal(p.done, 3);
    assert.equal(p.total, 3);
  }
});

test("hybrid: attending one live session completes the course", () => {
  const p = courseProgress(
    hybrid([live("l1", "2026-11-30T08:00"), live("l2", "2026-12-18T08:00")]),
    new Set(["l1"]),
    NOW
  );
  assert.equal(p.complete, true);
  assert.equal(p.pct, 100);
});

test("hybrid: partial video progress ignores live dates and notes", () => {
  const p = courseProgress(hybrid([live("l1", "2026-12-18T08:00")]), new Set(["v1"]), NOW);
  assert.equal(p.complete, false);
  assert.equal(p.done, 1);
  assert.equal(p.total, 3);
  assert.equal(p.pct, 33);
});

test("hybrid: optional videos are not required", () => {
  const units = [...hybrid([live("l1", "2026-12-18T08:00")]), unit("bonus", "VIDEO", "OPTIONAL")];
  const p = courseProgress(units, new Set(["v1", "v2", "v3"]), NOW);
  assert.equal(p.complete, true);
});

test("graded hybrid: needs training path AND every exercise", () => {
  const units = [
    live("l1", "2026-12-28T08:00"),
    ...videos,
    unit("a1", "FILE_ASSIGNMENT", "GRADED"),
    unit("a2", "FILE_ASSIGNMENT", "GRADED"),
  ];
  const noEx = courseProgress(units, new Set(["v1", "v2", "v3"]), NOW);
  assert.equal(noEx.mode, "graded-hybrid");
  assert.equal(noEx.complete, false);
  assert.equal(noEx.pct, 60);
  const all = courseProgress(units, new Set(["v1", "v2", "v3", "a1", "a2"]), NOW);
  assert.equal(all.complete, true);
  assert.equal(all.pct, 100);
});

test("standard: every required unit; never shows 100% when incomplete", () => {
  const units = [unit("n1", "NOTES"), unit("q1", "QUIZ"), live("past", "2026-01-01T08:00")];
  const p = courseProgress(units, new Set(["n1", "q1"]), NOW);
  assert.equal(p.mode, "standard");
  assert.equal(p.complete, false);
  assert.equal(p.pct, 99);
  const full = courseProgress(units, new Set(["n1", "q1", "past"]), NOW);
  assert.equal(full.complete, true);
  assert.equal(full.pct, 100);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cohortList,
  openCohort,
  postVisible,
  scopeUnits,
  viewerCohort,
} from "./course-cohorts";

const SLUG = "cybertips-a-to-z";
const units = [
  { id: "notes", cohort: null, completionRule: null },
  { id: "dec-replay", cohort: "2026-12", completionRule: null },
  { id: "jan-live", cohort: "2027-01", completionRule: null },
];

test("non-cohort courses are untouched", () => {
  assert.equal(scopeUnits(units, "other", null), units);
  assert.equal(viewerCohort("other", "2026-12"), null);
  assert.equal(openCohort("other"), null);
});

test("new (Jan) learner cannot see earlier cohort units", () => {
  const ids = scopeUnits(units, SLUG, "2027-01").map((u) => u.id);
  assert.deepEqual(ids, ["notes", "jan-live"]);
});

test("past (Dec) learner sees later units only as optional", () => {
  const scoped = scopeUnits(units, SLUG, "2026-12");
  assert.deepEqual(scoped.map((u) => u.id), ["notes", "dec-replay", "jan-live"]);
  assert.equal(scoped.find((u) => u.id === "jan-live")!.completionRule, "OPTIONAL");
  assert.equal(scoped.find((u) => u.id === "dec-replay")!.completionRule, null);
});

test("admins see every unit", () => {
  assert.equal(scopeUnits(units, SLUG, "2027-01", true).length, 3);
});

test("unstamped viewer falls back to the open cohort", () => {
  assert.equal(viewerCohort(SLUG, null), openCohort(SLUG));
  assert.equal(viewerCohort(SLUG, "2026-12"), "2026-12");
});

test("board posts: shared + own cohort only", () => {
  assert.equal(postVisible(null, "2027-01"), true);
  assert.equal(postVisible("2027-01", "2027-01"), true);
  assert.equal(postVisible("2026-12", "2027-01"), false);
  assert.equal(postVisible("2027-01", "2026-12"), false);
  assert.equal(postVisible("2026-12", "2027-01", true), true);
});

test("cohort list is sorted and includes open", () => {
  const list = cohortList(SLUG);
  assert.deepEqual(list, [...list].sort());
  assert.ok(list.includes(openCohort(SLUG)!));
});

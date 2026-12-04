/**
 * Single source of truth for "how far along is this learner" and "has this
 * learner finished the course". Prisma-free and pure so it can be unit-tested
 * and shared by the certificate gate, the course overview, the player, the
 * dashboard and the admin user page.
 *
 * Three completion models, selected automatically per course:
 *
 *  - HYBRID (has LIVE_SESSION and VIDEO units, no FILE_ASSIGNMENT): complete
 *    after attending ANY one live session OR finishing ALL on-demand videos.
 *    Progress is measured on the video track only, so adding/removing live
 *    dates never changes a learner's progress or revokes completion.
 *
 *  - GRADED HYBRID (hybrid + FILE_ASSIGNMENT units, e.g. Advanced Datapilot 10
 *    for SAPS): (ALL videos OR ALL live dates) AND every exercise passed.
 *    Progress is measured on videos + exercises.
 *
 *  - STANDARD: every required unit must be complete. Live sessions that have
 *    already ended are left out of the progress bar (they're archived), but
 *    completion still requires every required unit.
 *
 * OPTIONAL units never count anywhere.
 */

export type CompletionUnit = {
  id: string;
  type: string;
  completionRule?: string | null;
  data?: unknown;
};

export type CompletionMode = "hybrid" | "graded-hybrid" | "standard";

export type CourseProgress = {
  mode: CompletionMode;
  /** Certificate requirements met (evaluation gate aside). */
  complete: boolean;
  /** 0-100. Always 100 when complete; never 100 when not complete. */
  pct: number;
  /** Units counted toward the progress bar. */
  done: number;
  total: number;
};

/** True when a LIVE_SESSION unit's scheduled end (+ grace) is in the past. */
export function liveSessionEnded(
  unit: { type: string; data?: unknown },
  now: Date = new Date(),
  graceHours = 3
): boolean {
  if (unit.type !== "LIVE_SESSION") return false;
  const d = (unit.data as Record<string, unknown>) ?? {};
  const raw = typeof d.startsAt === "string" ? d.startsAt : "";
  if (!raw) return false;
  const start = new Date(raw);
  if (Number.isNaN(start.getTime())) return false;
  const durMin = typeof d.durationMin === "number" ? d.durationMin : 60;
  const end = start.getTime() + durMin * 60_000 + graceHours * 3_600_000;
  return now.getTime() > end;
}

export function completionMode(units: CompletionUnit[]): CompletionMode {
  const req = units.filter((u) => u.completionRule !== "OPTIONAL");
  const hasLive = req.some((u) => u.type === "LIVE_SESSION");
  const hasVideo = req.some((u) => u.type === "VIDEO");
  const hasAssign = req.some((u) => u.type === "FILE_ASSIGNMENT");
  if (hasLive && hasVideo) return hasAssign ? "graded-hybrid" : "hybrid";
  return "standard";
}

function ratio(done: number, total: number, complete: boolean): number {
  if (complete) return 100;
  if (total === 0) return 0;
  // Never show 100% for an incomplete course.
  return Math.min(99, Math.round((done / total) * 100));
}

export function courseProgress(
  allUnits: CompletionUnit[],
  completed: Set<string>,
  now: Date = new Date()
): CourseProgress {
  const units = allUnits.filter((u) => u.completionRule !== "OPTIONAL");
  const mode = completionMode(units);
  if (units.length === 0) return { mode, complete: false, pct: 0, done: 0, total: 0 };

  const has = (u: CompletionUnit) => completed.has(u.id);
  const live = units.filter((u) => u.type === "LIVE_SESSION");
  const videos = units.filter((u) => u.type === "VIDEO");
  const assigns = units.filter((u) => u.type === "FILE_ASSIGNMENT");

  if (mode === "hybrid") {
    const complete = live.some(has) || videos.every(has);
    const done = complete ? videos.length : videos.filter(has).length;
    return { mode, complete, pct: ratio(done, videos.length, complete), done, total: videos.length };
  }

  if (mode === "graded-hybrid") {
    const training = videos.every(has) || live.every(has);
    const complete = training && assigns.every(has);
    const track = [...videos, ...assigns];
    const done = complete ? track.length : track.filter(has).length;
    return { mode, complete, pct: ratio(done, track.length, complete), done, total: track.length };
  }

  const complete = units.every(has);
  const shown = units.filter((u) => !liveSessionEnded(u, now));
  const done = complete ? shown.length : shown.filter(has).length;
  return { mode, complete, pct: ratio(done, shown.length, complete), done, total: shown.length };
}

/**
 * Live-cohort classes inside a single course. Prisma-free (client-safe, pure).
 *
 * A cohort is a sortable "YYYY-MM" label. Enrollment.cohort = the learner's
 * class; Unit.cohort / BoardPost.cohort = the class an item belongs to, null =
 * shared with everyone.
 *
 * Rules for a learner in cohort C (admins see everything):
 *  - Units: shared (null) + own cohort + LATER cohorts are visible. Earlier
 *    cohorts' replays/live sessions are hidden so new students can't jump ahead.
 *  - Only shared + own-cohort units count toward progress/completion. Later
 *    cohorts' units are shown as optional refreshers, so they never change a
 *    past learner's progress or certificate.
 *  - Board posts: shared (null, instructor "all cohorts" posts) + own cohort.
 *
 * Only courses listed in COURSE_COHORTS are affected; every other course
 * behaves exactly as before.
 */

export interface CohortConfig {
  /** Cohort new enrollments are placed in. */
  open: string;
  /** Display labels, oldest first. */
  labels: Record<string, string>;
}

export const COURSE_COHORTS: Record<string, CohortConfig> = {
  "cybertips-a-to-z": {
    open: "2027-01",
    labels: {
      "2026-12": "Dec 2026 class",
      "2027-01": "Jan 2027 class",
    },
  },
};

export function cohortConfig(slug: string): CohortConfig | null {
  return COURSE_COHORTS[slug] ?? null;
}

export function isCohortCourse(slug: string): boolean {
  return !!COURSE_COHORTS[slug];
}

/** Cohort to stamp on a NEW enrollment (null for non-cohort courses). */
export function openCohort(slug: string): string | null {
  return COURSE_COHORTS[slug]?.open ?? null;
}

/** All known cohorts for a course, oldest first. */
export function cohortList(slug: string): string[] {
  const c = COURSE_COHORTS[slug];
  if (!c) return [];
  const set = new Set([...Object.keys(c.labels), c.open]);
  return [...set].sort();
}

export function cohortLabel(slug: string, cohort: string | null | undefined): string {
  if (!cohort) return "All cohorts";
  return COURSE_COHORTS[slug]?.labels[cohort] ?? `${cohort} class`;
}

/**
 * Effective cohort for a viewer. Learners without a stamped cohort (not yet
 * enrolled, or legacy rows) are treated as the open cohort.
 */
export function viewerCohort(slug: string, enrollmentCohort: string | null | undefined): string | null {
  if (!isCohortCourse(slug)) return null;
  return enrollmentCohort || openCohort(slug);
}

/** Can a learner in `viewer` see a unit tagged `unitCohort`? */
export function unitVisible(
  unitCohort: string | null | undefined,
  viewer: string | null,
  isAdmin = false
): boolean {
  if (isAdmin || !unitCohort) return true;
  if (!viewer) return false;
  return unitCohort >= viewer;
}

/** Does a unit tagged `unitCohort` count toward a `viewer`'s progress? */
export function unitRequiredFor(
  unitCohort: string | null | undefined,
  viewer: string | null
): boolean {
  if (!unitCohort) return true;
  return unitCohort === viewer;
}

/** Can a learner in `viewer` see a board post tagged `postCohort`? */
export function postVisible(
  postCohort: string | null | undefined,
  viewer: string | null,
  isAdmin = false
): boolean {
  if (isAdmin || !postCohort) return true;
  return postCohort === viewer;
}

/**
 * Scope a unit list to a learner: drop hidden units and mark later-cohort
 * units OPTIONAL so they never count toward progress/completion.
 * `slug` gates the whole thing — non-cohort courses are returned untouched.
 * Admin viewers keep every unit; progress for admins uses their own cohort.
 */
export function scopeUnits<
  U extends { cohort?: string | null; completionRule?: string | null },
>(units: U[], slug: string, viewer: string | null, isAdmin = false): U[] {
  if (!isCohortCourse(slug)) return units;
  return units
    .filter((u) => unitVisible(u.cohort, viewer, isAdmin))
    .map((u) =>
      unitRequiredFor(u.cohort, viewer) ? u : { ...u, completionRule: "OPTIONAL" }
    );
}

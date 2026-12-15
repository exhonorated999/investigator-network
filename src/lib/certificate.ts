import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { certOnEvaluation, evaluationFor } from "@/lib/evaluation-config";
import { courseProgress } from "@/lib/completion";
import { isCohortCourse, scopeUnits, viewerCohort } from "@/lib/course-cohorts";

/**
 * Certificate issuance. Issuance is idempotent (unique userId+courseId).
 *
 * Two completion models, selected automatically per course:
 *
 *  - HYBRID (a course that offers both a live path and a self-paced path —
 *    detected as "has at least one LIVE_SESSION unit AND at least one VIDEO
 *    unit"): the learner completes the course by EITHER attending one live
 *    session OR finishing the entire on-demand video track. Course Notes and
 *    the certificate placeholder unit are never required on this path.
 *
 *    GRADED HYBRID variant — a hybrid course that ALSO has FILE_ASSIGNMENT
 *    units (e.g. Advanced Datapilot 10 for SAPS): the exercises are mandatory
 *    and pass-graded, and the training path is stricter — finish ALL videos OR
 *    attend ALL live dates, AND pass every exercise.
 *
 *  - STANDARD (everything else): every unit in the course must be COMPLETE.
 */

function makeSerial(): string {
  const year = new Date().getFullYear();
  const rand = randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
  return `IN-${year}-${rand}`;
}

/**
 * True when the user has satisfied the course's completion requirements.
 *
 * See the module doc above for the hybrid vs standard rule.
 */
export async function isCourseComplete(
  userId: string,
  courseId: string
): Promise<boolean> {
  // Courses whose evaluation alone earns the certificate have no unit
  // requirement (the evaluation gate in maybeIssueCertificate still applies).
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { slug: true },
  });
  if (course && certOnEvaluation(course.slug)) return true;

  const rawUnits = await prisma.unit.findMany({
    where: { section: { courseId } },
    select: { id: true, type: true, completionRule: true, data: true, cohort: true },
  });
  // Cohort courses: only shared + own-class units count (later classes'
  // sessions never change a past learner's completion).
  const enr =
    course && isCohortCourse(course.slug)
      ? await prisma.enrollment.findUnique({
          where: { userId_courseId: { userId, courseId } },
          select: { cohort: true },
        })
      : null;
  const allUnits = course
    ? scopeUnits(rawUnits, course.slug, viewerCohort(course.slug, enr?.cohort))
    : rawUnits;
  if (allUnits.length === 0) return false;

  const completeRows = await prisma.unitProgress.findMany({
    where: {
      userId,
      status: "COMPLETE",
      unitId: { in: allUnits.map((u) => u.id) },
    },
    select: { unitId: true },
  });
  const done = new Set(completeRows.map((r) => r.unitId));
  return courseProgress(allUnits, done).complete;
}

/**
 * True when the course has no end-of-course evaluation configured, or the
 * learner has already submitted it.
 */
export async function evaluationSatisfied(
  userId: string,
  courseId: string
): Promise<boolean> {
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    select: { slug: true },
  });
  if (!course || !evaluationFor(course.slug)) return true;
  const ev = await prisma.courseEvaluation.findUnique({
    where: { userId_courseId: { userId, courseId } },
    select: { id: true },
  });
  return !!ev;
}

/**
 * Issue a certificate if the course is complete and none exists yet.
 * Returns the certificate (existing or new), or null if not yet earned.
 */
export async function maybeIssueCertificate(userId: string, courseId: string) {
  const existing = await prisma.certificate.findUnique({
    where: { userId_courseId: { userId, courseId } },
  });
  if (existing) return existing;

  if (!(await isCourseComplete(userId, courseId))) return null;

  // Courses with an end-of-course evaluation hold the certificate until the
  // learner has submitted it.
  if (!(await evaluationSatisfied(userId, courseId))) return null;

  try {
    return await prisma.certificate.create({
      data: { userId, courseId, serial: makeSerial() },
    });
  } catch {
    // Race: another request issued it first.
    return prisma.certificate.findUnique({
      where: { userId_courseId: { userId, courseId } },
    });
  }
}

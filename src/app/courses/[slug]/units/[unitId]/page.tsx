import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireViewer } from "@/lib/viewer";
import { SignOutButton } from "@/components/sign-out";
import { ThemeToggle } from "@/components/theme-toggle";
import { UnitView } from "@/components/unit-view";
import { QuizTaker } from "@/components/quiz-taker";
import { CompletionGate } from "@/components/completion-gate";
import { InteractionProvider } from "@/components/blocks/interaction-store";
import { readNotesDoc } from "@/lib/blocks";
import { computeGate, loadInteractions } from "@/lib/interactions";
import { testGate } from "@/lib/gating";
import {
  loadCourseBySlug,
  flattenUnits,
  progressMap,
  loadedCourseProgress,
  neighbors,
  scopeCourse,
  UNIT_ICON,
} from "@/lib/course";
import { setUnitComplete } from "../../../actions";
import { evaluationFor } from "@/lib/evaluation-config";
import { evaluationSatisfied, isCourseComplete } from "@/lib/certificate";
import { boardEnabled } from "@/lib/board-config";
import { loadBoard } from "@/lib/board";
import { BoardPanel } from "@/components/board/board-panel";

export const dynamic = "force-dynamic";

export default async function CoursePlayer({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; unitId: string }>;
  searchParams: Promise<{ board?: string }>;
}) {
  const { slug, unitId } = await params;
  const { board: boardParam } = await searchParams;
  const user = await requireViewer();
  const isAdmin = user.role === "ADMIN";

  const fullCourse = await loadCourseBySlug(slug);
  if (!fullCourse) notFound();
  if (fullCourse.status !== "PUBLISHED" && !isAdmin) redirect("/dashboard");

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: user.id, courseId: fullCourse.id } },
  });
  // Admins can preview without enrolling; learners must enroll first.
  if (!enrollment && !isAdmin) redirect(`/courses/${slug}`);

  // Cohort courses: earlier classes' units are hidden (404 on direct URL).
  const course = scopeCourse(fullCourse, enrollment?.cohort, isAdmin);
  const units = flattenUnits(course);
  const current = units.find((u) => u.id === unitId);
  if (!current) notFound();

  const completed = await progressMap(user.id, course);
  const progress = loadedCourseProgress(course, completed);
  const pct = progress.pct;
  const { prevId, nextId, index, total } = neighbors(course, unitId);
  const isDone = completed.has(unitId);
  const doneCount = progress.done;
  const progressTotal = progress.total;

  // Interactive blocks in a NOTES unit record per-learner answers, and can be
  // marked required — in which case they gate completion. Load that state here
  // rather than inside UnitView, because the completion button sits outside the
  // unit body and has to react to the same store.
  const notesBlocks =
    current.type === "NOTES"
      ? readNotesDoc((current.data as Record<string, unknown>) ?? {}).blocks
      : [];
  // An admin previewing without an enrollment has no record to load and must
  // never be gated by it.
  const isPreview = !enrollment && isAdmin;
  const answers = isPreview ? {} : await loadInteractions(user.id, current.id);
  const gate = isPreview
    ? { outstanding: [], total: 0, satisfied: 0, passed: true }
    : computeGate(notesBlocks, answers);

  // For a graded FILE_ASSIGNMENT, load the learner's latest submission so the
  // unit view can show pending / passed / failed and allow resubmission.
  const assignmentSubmission =
    current.type === "FILE_ASSIGNMENT" &&
    current.completionRule === "GRADED" &&
    !isPreview
      ? await prisma.assignmentSubmission.findFirst({
          where: { userId: user.id, unitId: current.id },
          orderBy: { submittedAt: "desc" },
          select: { status: true, feedback: true },
        })
      : null;

  // A graded test can be locked behind the hands-on assignments. Admins
  // previewing are never gated.
  const test =
    current.type === "QUIZ" && !isPreview
      ? await testGate(user.id, course.id)
      : null;

  // End-of-course evaluation (if configured) is listed after the last unit.
  const evalConfig = evaluationFor(slug);
  const evalDone =
    !!evalConfig && !isPreview && (await evaluationSatisfied(user.id, course.id));
  const courseComplete =
    !!evalConfig && !evalDone && (await isCourseComplete(user.id, course.id));

  // Class board (slide-out from the outline).
  const boardOn = boardEnabled(slug);
  const boardPosts = boardOn ? await loadBoard(course.id, user.id, isAdmin) : [];

  return (
    <div className="min-h-screen md:grid md:grid-cols-[320px_1fr]">
      {/* ----------------------------------------------------------- outline */}
      <aside className="relative z-40 border-b border-border bg-surface md:sticky md:top-0 md:min-h-screen md:border-b-0 md:border-r">
        <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
          <Image src="/brand/logo.png" alt="" width={28} height={28} />
          <Link
            href={`/courses/${slug}`}
            className="display-sm text-[13px] text-foreground transition hover:text-accent-bright"
          >
            {course.title}
          </Link>
        </div>

        {/* progress */}
        <div className="border-b border-border px-4 py-3">
          <div className="mb-2 flex items-baseline justify-between">
            <span className="font-mono text-[11px] text-muted">
              {doneCount}/{progressTotal} units
            </span>
            <span className="font-display text-lg font-bold text-accent-bright">
              {pct}%
            </span>
          </div>
          <div className="h-[6px] w-full overflow-hidden bg-[rgba(255,255,255,0.06)]">
            <div
              className="h-full bg-gradient-to-r from-accent to-accent-bright transition-all"
              style={{
                width: `${pct}%`,
                boxShadow: "0 0 12px rgba(0,180,216,0.7)",
              }}
            />
          </div>
        </div>

        <nav className="pb-6">
          {boardOn ? (
            // Renders a tab on the sidebar edge + the drawer (portaled to body).
            <BoardPanel
                slug={slug}
                courseTitle={course.title}
                posts={boardPosts}
                viewer={{
                  id: user.id,
                  name: user.name,
                  agency: user.agency,
                  isAdmin,
                }}
                initialOpen={!!boardParam}
                focusPostId={boardParam && boardParam !== "1" ? boardParam : null}
              />
          ) : null}

          {course.sections.map((section) => (
            <div key={section.id} className="mt-3">
              <p className="eyebrow eyebrow-muted px-4 py-1.5 text-[10px]">
                {section.title}
              </p>
              <ul>
                {section.units.map((u) => {
                  const active = u.id === unitId;
                  const done = completed.has(u.id);
                  const uIdx = units.findIndex((x) => x.id === u.id);
                  return (
                    <li key={u.id}>
                      <Link
                        href={`/courses/${slug}/units/${u.id}`}
                        className={`flex items-center gap-3 px-4 py-2.5 text-sm transition ${
                          active
                            ? "border-l-2 border-accent bg-surface-2 text-foreground"
                            : "border-l-2 border-transparent text-muted hover:bg-surface-2 hover:text-foreground"
                        }`}
                        style={
                          active
                            ? { boxShadow: "inset 2px 0 12px rgba(0,180,216,0.25)" }
                            : undefined
                        }
                      >
                        <span className="font-mono text-[11px] text-muted">
                          {(uIdx + 1).toString().padStart(2, "0")}
                        </span>
                        <span className="flex-1 truncate">{u.title}</span>
                        {done ? (
                          <span className="text-xs text-success">✓</span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          {evalConfig ? (
            <div className="mt-3">
              <p className="eyebrow eyebrow-muted px-4 py-1.5 text-[10px]">
                Wrap-up
              </p>
              <Link
                href={`/courses/${slug}/evaluation`}
                className="flex items-center gap-3 border-l-2 border-transparent px-4 py-2.5 text-sm text-muted transition hover:bg-surface-2 hover:text-foreground"
              >
                <span className="font-mono text-[11px] text-gold">★</span>
                <span className="flex-1 truncate">Course Evaluation</span>
                {evalDone ? (
                  <span className="text-xs text-success">✓</span>
                ) : !courseComplete ? (
                  <span className="text-xs" title="Unlocks when the course is complete">
                    🔒
                  </span>
                ) : (
                  <span className="text-xs text-gold">Required</span>
                )}
              </Link>
            </div>
          ) : null}
        </nav>
      </aside>

      {/* ----------------------------------------------------------- content */}
      <div className="flex min-h-screen flex-col">
        <header className="flex items-center justify-between border-b border-border px-6 py-3">
          <Link
            href="/dashboard"
            className="eyebrow eyebrow-muted transition hover:text-accent-bright"
          >
            ← My training
          </Link>
          <div className="flex items-center gap-4">
            <span className="font-mono text-xs text-muted">
              UNIT {String(index + 1).padStart(2, "0")} OF {String(total).padStart(2, "0")}
            </span>
            <ThemeToggle />
            <SignOutButton />
          </div>
        </header>

        <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-10">
          <span className="tag-chip tag-chip-cyan">
            {UNIT_ICON[current.type]} {current.type.replace("_", " ")}
          </span>
          <h1 className="display-lg mt-4">{current.title}</h1>

          {/* The provider spans the unit body AND the completion control, so
              answering the last required block enables the button without a
              round trip. */}
          <InteractionProvider
            unitId={current.id}
            initialAnswers={answers}
            initialOutstanding={gate.outstanding}
            requiredTotal={gate.total}
            preview={isPreview}
          >
            <div className="mt-8">
              {current.type === "QUIZ" ? (
                test && !test.unlocked ? (
                  <div className="panel rule-top-gold border-gold/40 p-6">
                    <span className="tag-chip">🔒 Locked</span>
                    <h3 className="display-sm mt-4">Finish your assignments first</h3>
                    <p className="mt-3 max-w-[60ch] text-[15px] text-muted">
                      The final test unlocks once you&apos;ve completed all{" "}
                      {test.total} capture-the-flag assignments. You&apos;ve
                      finished {test.done} of {test.total}.
                    </p>
                    <ul className="mt-4 space-y-1.5">
                      {test.outstanding.map((title) => (
                        <li
                          key={title}
                          className="flex items-center gap-2 font-mono text-xs text-muted"
                        >
                          <span className="text-muted/40">○</span> {title}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <QuizTaker unitId={current.id} slug={slug} userId={user.id} />
                )
              ) : (
                <UnitView unit={current} slug={slug} submission={assignmentSubmission} />
              )}
            </div>

            {/* Completion */}
            {current.type !== "FILE_ASSIGNMENT" && current.type !== "QUIZ" ? (
              <CompletionGate
                unitId={current.id}
                slug={slug}
                isDone={isDone}
                action={setUnitComplete}
              />
            ) : current.type === "FILE_ASSIGNMENT" && isDone ? (
              <p className="mt-8 text-sm text-success">✓ Assignment submitted.</p>
            ) : null}
          </InteractionProvider>

          {/* Prev / next */}
          <div className="mt-12 flex items-center justify-between border-t border-border pt-6">
            {prevId ? (
              <Link
                href={`/courses/${slug}/units/${prevId}`}
                className="btn btn-ghost btn-sm"
              >
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            {nextId ? (
              <Link
                href={`/courses/${slug}/units/${nextId}`}
                className="btn btn-ghost btn-sm"
              >
                Next →
              </Link>
            ) : evalConfig && !evalDone ? (
              <Link href={`/courses/${slug}/evaluation`} className="btn btn-gold">
                Next: Course Evaluation →
              </Link>
            ) : (
              <Link href={`/courses/${slug}`} className="btn btn-gold">
                Finish
              </Link>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

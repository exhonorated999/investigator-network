import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { marked } from "marked";
import { prisma } from "@/lib/prisma";
import { requireViewer } from "@/lib/viewer";
import { SiteHeader } from "@/components/site-header";
import {
  loadCourseBySlug,
  flattenUnits,
  progressMap,
  loadedCourseProgress,
  liveSessionEnded,
  scopeCourse,
  UNIT_ICON,
} from "@/lib/course";
import { cohortLabel, isCohortCourse } from "@/lib/course-cohorts";
import { maybeIssueCertificate } from "@/lib/certificate";
import { certOnEvaluation } from "@/lib/evaluation-config";
import { UNIT_LABEL } from "@/lib/units";
import { CourseForum } from "@/components/course-forum";
import { loadQuestions } from "@/lib/course-forum";
import { boardEnabled } from "@/lib/board-config";
import { sanitizeHtml } from "@/lib/sanitize-html";
import { PROSE_INLINE } from "@/components/blocks/prose";
import {
  courseCheckout,
  invoiceMailto,
  notifyMailto,
  DEFAULT_INVOICE_EMAIL,
} from "@/lib/course-checkout";
import { enroll } from "../actions";
import { ViperLanding, VIPER_LANDING_SLUG } from "@/components/course-landing/viper-landing";
import {
  FirstWaveLanding,
  FIRSTWAVE_LANDING_SLUG,
} from "@/components/course-landing/firstwave-landing";
import {
  OversightLanding,
  OVERSIGHT_LANDING_SLUG,
} from "@/components/course-landing/oversight-landing";

/**
 * A course description doubles as its landing page. Short descriptions are
 * plain sentences; long ones are authored in markdown (headings, lists, links).
 * Rendering through marked + the sanitizer covers both — a one-line
 * description just becomes a single paragraph.
 */
function descriptionHtml(markdown: string): string {
  const text = String(markdown ?? "").trim();
  if (!text) return "";
  try {
    return sanitizeHtml(marked.parse(text, { async: false }) as string);
  } catch {
    return "";
  }
}

/** True when the description is long/structured enough to warrant panel treatment. */
function isLongDescription(text: string): boolean {
  return text.trim().length > 320 || /^#{1,3}\s|\n[-*]\s/m.test(text);
}

export const dynamic = "force-dynamic";

export default async function CourseOverview({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { slug } = await params;
  const { error } = await searchParams;
  const user = await requireViewer();

  const fullCourse = await loadCourseBySlug(slug);
  if (!fullCourse) notFound();

  const isAdmin = user.role === "ADMIN";
  // Non-admins can only view published courses.
  if (fullCourse.status !== "PUBLISHED" && !isAdmin) redirect("/dashboard");

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: user.id, courseId: fullCourse.id } },
  });
  // Cohort courses: hide earlier classes' replays/live sessions from this
  // learner; later classes' show as optional refreshers.
  const course = scopeCourse(fullCourse, enrollment?.cohort, isAdmin);
  const cohortCourse = isCohortCourse(slug);

  // Audience + privacy gating (admins bypass). A learner may only see a course
  // on their own side, unless they've been explicitly enrolled into it. Private
  // courses are invisible unless enrolled.
  if (!isAdmin) {
    const audienceOk = course.audiences.includes(user.audience);
    if ((!audienceOk || course.isPrivate) && !enrollment) notFound();
  }

  const completed = enrollment ? await progressMap(user.id, course) : new Set<string>();
  const now = new Date();
  const progress = loadedCourseProgress(course, completed, now);
  const pct = progress.pct;
  // Passed live sessions are archived: hidden from the curriculum below, but
  // their records stay in the DB (metrics + reminder anchors). `visibleUnits`
  // drives display + navigation numbering so there are no gaps.
  const units = flattenUnits(course).filter((u) => !liveSessionEnded(u, now));
  const firstUnit = units[0];

  // Issue on view too: completion can be reached without a progress event
  // (imported progress, rule changes, live dates added/removed), so a learner
  // who has met the requirements always finds their certificate here.
  const certificate =
    enrollment && (progress.complete || certOnEvaluation(slug))
      ? await maybeIssueCertificate(user.id, course.id)
      : null;

  const totalUnits = progress.total;
  const doneCount = progress.done;

  // Course forum — visible to enrolled learners and admins.
  // Courses with a Class Board (slide-out in the player) drop the overview Q&A.
  const canForum = (isAdmin || !!enrollment) && !boardEnabled(slug);
  const questions = canForum ? await loadQuestions(course.id) : [];

  // Landing-page treatment: long markdown descriptions render as a panel
  // below the enrollment call-to-action instead of a single hero paragraph.
  const longDescription = isLongDescription(course.description ?? "");
  const landingHtml = longDescription ? descriptionHtml(course.description) : "";

  // PAID courses have no in-app checkout — payment is off-site and an admin
  // enrolls the attendee afterwards, so the free self-enroll button is
  // suppressed and replaced with the purchase call-to-action.
  const checkout = courseCheckout(slug);
  const isPaid = course.pricing === "PAID";
  const invoiceEmail = checkout?.invoiceEmail || DEFAULT_INVOICE_EMAIL;
  const registrationOpen = checkout?.registrationOpen !== false;

  // Bespoke marketing landings (Project V.I.P.E.R., FirstWave, Oversight). They
  // replace the plain header + "open for enrollment" panel; progress +
  // curriculum stay.
  const isViper = slug === VIPER_LANDING_SLUG;
  const isFirstWave = slug === FIRSTWAVE_LANDING_SLUG;
  const isOversight = slug === OVERSIGHT_LANDING_SLUG;
  const hasLanding = isViper || isFirstWave || isOversight;
  const btn = isFirstWave ? "btn-fw" : isOversight ? "btn-po" : "btn-viper";
  const viperSections = isViper
    ? course.sections
        .map((s) => ({
          title: s.title,
          units: s.units.filter((u) => !liveSessionEnded(u, now)).map((u) => u.title),
        }))
        .filter((s) => s.units.length > 0)
    : [];
  const landingCta = !hasLanding ? null : enrollment ? (
    <>
      {firstUnit ? (
        <Link href={`/courses/${slug}/units/${firstUnit.id}`} className={`btn ${btn}`}>
          {pct > 0 ? `Resume course · ${pct}%` : "Start the course →"}
        </Link>
      ) : null}
      {certificate ? (
        <Link href={`/certificates/${certificate.serial}`} className={`btn ${btn}-ghost`}>
          🏅 View certificate
        </Link>
      ) : null}
    </>
  ) : course.status === "PUBLISHED" && !isPaid ? (
    <form action={enroll}>
      <input type="hidden" name="slug" value={slug} />
      <button className={`btn ${btn}`}>Enroll free →</button>
    </form>
  ) : (
    <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#a9b4c2]">
      Publish this course to allow enrollment.
    </p>
  );

  return (
    <div className="min-h-screen">
      <SiteHeader name={user.name} isAdmin={isAdmin} />
      <main className={`mx-auto px-5 pb-20 pt-8 ${hasLanding ? "max-w-6xl" : "max-w-4xl"}`}>
        <Link
          href="/dashboard"
          className="eyebrow eyebrow-muted transition hover:text-accent-bright"
        >
          ← Back to my training
        </Link>

        {hasLanding ? (
          <>
            {course.status !== "PUBLISHED" ? (
              <p className="mt-4">
                <span className="tag-chip">{`// ${course.status} — ADMIN PREVIEW`}</span>
              </p>
            ) : null}
            {isFirstWave ? (
              <FirstWaveLanding
                lessonCount={units.filter((u) => u.type === "VIDEO").length}
                hours={course.trainingHours}
                cta={landingCta}
                enrolled={!!enrollment}
              />
            ) : isOversight ? (
              <OversightLanding
                lessonCount={units.filter((u) => u.type === "VIDEO").length}
                cta={landingCta}
                enrolled={!!enrollment}
              />
            ) : (
              <ViperLanding
                sections={viperSections}
                lessonCount={units.filter((u) => u.type === "VIDEO").length}
                cta={landingCta}
                enrolled={!!enrollment}
              />
            )}
          </>
        ) : (
        <>
        {/* ----------------------------------------------------------- header */}
        <header className="reveal reveal-1 mt-5">
          <div className="flex items-center gap-3">
            {course.category ? (
              <span className="eyebrow">{course.category.name}</span>
            ) : null}
            {course.status !== "PUBLISHED" ? (
              <span className="tag-chip">
                // {course.status} — ADMIN PREVIEW
              </span>
            ) : null}
          </div>
          <h1 className="display-lg mt-4">
            {course.title}
          </h1>
          {course.description && !longDescription ? (
            <p className="mt-4 max-w-2xl text-lg text-muted">
              {course.description}
            </p>
          ) : null}
          {course.instructor?.trim() || course.trainingHours ? (
            <p className="mt-4 font-mono text-xs uppercase tracking-[0.14em] text-muted">
              {course.instructor?.trim() ? `Instructor: ${course.instructor}` : ""}
              {course.instructor?.trim() && course.trainingHours ? "  ·  " : ""}
              {course.trainingHours ? `${course.trainingHours} training hours` : ""}
            </p>
          ) : null}
        </header>
        </>
        )}

        {/* ----------------------------------------------------- progress panel */}
        {enrollment ? (
          <div className={`panel rule-top reveal reveal-2 p-6 ${hasLanding ? "mt-16" : "mt-8"}`}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow eyebrow-muted">Case progress</p>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="font-display text-4xl font-black text-accent-bright">
                    {pct}%
                  </span>
                  <span className="font-mono text-xs text-muted">
                    {doneCount}/{totalUnits} units
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {firstUnit ? (
                  <Link
                    href={`/courses/${slug}/units/${firstUnit.id}`}
                    className="btn btn-primary"
                  >
                    {pct > 0 ? "Resume" : "Start course"}
                  </Link>
                ) : null}
                {certificate ? (
                  <Link
                    href={`/certificates/${certificate.serial}`}
                    className="btn btn-gold"
                  >
                    🏅 View certificate
                  </Link>
                ) : null}
              </div>
            </div>
            <div className="mt-5">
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
          </div>
        ) : hasLanding ? null : course.status === "PUBLISHED" ? (
          isPaid && !registrationOpen ? (
            /* Paid but no upcoming cohort: hide pay/invoice so nobody buys a
               seat in a class that doesn't exist yet. */
            <div className="panel rule-top reveal reveal-2 mt-8 p-6">
              <p className="eyebrow eyebrow-gold">Registration closed</p>
              <p className="mt-2 max-w-xl text-muted">
                There are no upcoming class dates scheduled for this course
                right now. New dates will be announced soon — ask to be
                notified and we&apos;ll reach out as soon as registration
                opens.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <a
                  href={notifyMailto(course.title, invoiceEmail)}
                  className="btn btn-gold"
                >
                  ✉ Notify me of new dates
                </a>
              </div>
            </div>
          ) : isPaid ? (
            /* Paid: no self-enroll. Purchase off-site, then an admin enrolls. */
            <div className="panel rule-top reveal reveal-2 mt-8 p-6">
              {error === "payment_required" ? (
                <div className="mb-4 rounded-lg border border-gold/40 bg-[rgba(244,162,97,0.08)] p-3 text-[13px] text-gold">
                  This is a paid course — enrollment is granted by an
                  administrator after payment. Please complete your purchase or
                  request an invoice below.
                </div>
              ) : null}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="eyebrow eyebrow-gold">Enrollment by purchase</p>
                  <p className="mt-2 max-w-xl text-muted">
                    This is a paid course{checkout?.priceLabel ? ` — ${checkout.priceLabel}` : ""}.
                    There is no free self-enrollment. Seats are reserved on
                    payment: once your payment or agency invoice clears, an
                    administrator grants your account access and you will receive
                    your course materials.
                  </p>
                </div>
                {checkout?.priceLabel ? (
                  <span className="font-display text-2xl font-black text-accent-bright">
                    {checkout.priceLabel}
                  </span>
                ) : null}
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                {checkout?.checkoutUrl ? (
                  <a
                    href={checkout.checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-primary"
                  >
                    Register &amp; pay →
                  </a>
                ) : null}
                <a
                  href={invoiceMailto(course.title, invoiceEmail)}
                  className="btn btn-gold"
                >
                  ✉ Request an invoice
                </a>
              </div>
              {checkout?.note ? (
                <p className="mt-4 border-t border-border pt-4 font-mono text-xs leading-relaxed text-muted">
                  {checkout.note}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="panel rule-top reveal reveal-2 mt-8 p-6">
              <p className="text-muted">This course is open for enrollment.</p>
              <form action={enroll} className="mt-4">
                <input type="hidden" name="slug" value={slug} />
                <button className="btn btn-primary">Enroll</button>
              </form>
            </div>
          )
        ) : (
          <div className="panel rule-top reveal reveal-2 mt-8 p-6">
            <p className="text-muted">Publish this course to allow enrollment.</p>
          </div>
        )}

        {/* --------------------------------------------------- about / landing */}
        {landingHtml ? (
          <section className="reveal reveal-3 mt-12">
            <header className="border-b border-border pb-3">
              <p className="eyebrow eyebrow-gold">00 / Briefing</p>
              <h2 className="display-lg mt-2">About this course</h2>
            </header>
            <div
              className={`mt-6 ${PROSE_INLINE}`}
              dangerouslySetInnerHTML={{ __html: landingHtml }}
            />
          </section>
        ) : null}

        {/* -------------------------------------------------------- curriculum */}
        <section id="curriculum" className={`reveal reveal-3 ${hasLanding ? "mt-20" : "mt-12"}`}>
          <header className="flex items-end justify-between gap-4 border-b border-border pb-3">
            <div>
              <p className="eyebrow eyebrow-gold">{isViper ? "06 / Full curriculum" : isFirstWave || isOversight ? "05 / Course contents" : "01 / Curriculum"}</p>
              <h2 className="display-lg mt-2">Case file</h2>
            </div>
            <span className="font-mono text-xs text-muted">
              {totalUnits.toString().padStart(2, "0")} units
            </span>
          </header>

          <div className="mt-6 space-y-8">
            {course.sections.length === 0 ? (
              <p className="panel px-6 py-8 text-muted">
                No content yet.
              </p>
            ) : (
              course.sections.map((section, sIdx) => (
                <div key={section.id}>
                  <p className="eyebrow eyebrow-gold">
                    {(sIdx + 1).toString().padStart(2, "0")} / {section.title}
                  </p>
                  <ul className="mt-3 divide-y divide-border overflow-hidden border border-border">
                    {section.units
                      .filter((u) => !liveSessionEnded(u, now))
                      .map((u) => {
                      const done = completed.has(u.id);
                      const globalIdx = units.findIndex((x) => x.id === u.id);
                      const row = (
                        <div className="flex items-center gap-4 px-5 py-3.5">
                          <span className="font-mono text-xs text-muted">
                            {(globalIdx + 1).toString().padStart(2, "0")}
                          </span>
                          <span className="text-lg text-accent">
                            {UNIT_ICON[u.type]}
                          </span>
                          <span className="flex-1 text-[15px] text-foreground">
                            {u.title}
                          </span>
                          {cohortCourse && u.cohort ? (
                            <span className="tag-chip hidden sm:inline-flex">
                              {cohortLabel(slug, u.cohort)}
                            </span>
                          ) : u.completionRule === "OPTIONAL" ? (
                            <span className="tag-chip hidden sm:inline-flex">
                              Optional
                            </span>
                          ) : null}
                          <span className="tag-chip tag-chip-cyan hidden sm:inline-flex">
                            {UNIT_LABEL[u.type]}
                          </span>
                          {done ? (
                            <span className="text-sm text-success">✓</span>
                          ) : (
                            <span className="text-sm text-muted/40">○</span>
                          )}
                        </div>
                      );
                      return (
                        <li key={u.id} className="bg-surface/50">
                          {enrollment ? (
                            <Link
                              href={`/courses/${slug}/units/${u.id}`}
                              className="block transition hover:bg-surface-2"
                            >
                              {row}
                            </Link>
                          ) : (
                            row
                          )}
                        </li>
                      );
                    })}
                    {section.units.filter((u) => !liveSessionEnded(u, now)).length === 0 ? (
                      <li className="bg-surface/50 px-5 py-4 text-sm text-muted">
                        No units.
                      </li>
                    ) : null}
                  </ul>
                </div>
              ))
            )}
          </div>
        </section>

        {canForum ? (
          <CourseForum
            courseId={course.id}
            slug={slug}
            questions={questions}
            viewerId={user.id}
            isAdmin={isAdmin}
          />
        ) : null}
      </main>
    </div>
  );
}

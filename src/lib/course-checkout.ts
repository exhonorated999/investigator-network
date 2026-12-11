/**
 * Purchase details for PAID courses.
 *
 * The platform has no checkout of its own — payment happens off-site (Stripe
 * payment links) and an admin then enrolls the attendee manually. Rather than
 * add columns to Course for a handful of paid offerings, the payment link and
 * invoice contact live here, keyed by course slug.
 *
 * A PAID course with no entry still renders correctly: the overview page falls
 * back to "contact us to enroll" using DEFAULT_INVOICE_EMAIL.
 */

export interface CourseCheckout {
  /** Hosted payment page (Stripe payment link, etc.). */
  checkoutUrl: string;
  /** Where "request an invoice" mail goes. */
  invoiceEmail: string;
  /** Displayed price, e.g. "$795 per attendee". Free-text so it can say "per seat". */
  priceLabel?: string;
  /** One-line note under the buttons — seat limits, what's included, etc. */
  note?: string;
  /**
   * false = no upcoming class dates: the pay + invoice buttons are hidden and
   * visitors get a "notify me when dates open" link instead. Flip back to true
   * (or remove) once a new cohort is scheduled. Also deactivate the Stripe
   * payment link itself while closed — old emails/bookmarks still reach it.
   */
  registrationOpen?: boolean;
}

export const DEFAULT_INVOICE_EMAIL = "justin@intellect-le.com";

const CHECKOUTS: Record<string, CourseCheckout> = {
  "cybertips-a-to-z": {
    checkoutUrl: "https://buy.stripe.com/3cI8wOb886Tufsi2IY33W0a",
    invoiceEmail: "justin@intellect-le.com",
    priceLabel: "$600 per attendee",
    note:
      "Includes a lifetime Project V.I.P.E.R. license ($600 value), a 500 GB drive " +
      "with V.I.P.E.R. pre-installed and pre-registered, and access to the " +
      "Project V.I.P.E.R. course.",
    // Closed 2026-12-10: no new class dates scheduled yet.
    registrationOpen: false,
  },
};

export function courseCheckout(slug: string): CourseCheckout | null {
  return CHECKOUTS[slug] ?? null;
}

/** Prefilled "tell me when new dates open" mailto for a closed course. */
export function notifyMailto(courseTitle: string, email: string): string {
  const subject = `Notify me of new class dates — ${courseTitle}`;
  const body =
    `Please let me know when new class dates open for ${courseTitle}.\n\n` +
    `Name:\nAgency:\nAgency email:\nPhone:\n`;
  return (
    `mailto:${email}?subject=${encodeURIComponent(subject)}` +
    `&body=${encodeURIComponent(body)}`
  );
}

/** Prefilled invoice-request mailto for a course. */
export function invoiceMailto(courseTitle: string, email: string): string {
  const subject = `Invoice request — ${courseTitle}`;
  const body =
    `Please send an invoice for ${courseTitle}.\n\n` +
    `Agency:\nAttendee name(s):\nAgency email:\nPhone:\nBilling contact:\nPurchase order # (if any):\n`;
  return (
    `mailto:${email}?subject=${encodeURIComponent(subject)}` +
    `&body=${encodeURIComponent(body)}`
  );
}

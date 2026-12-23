// Operator contact and legal publication date shown on the legal pages, the landing footer and help
// (D31 P1 terms, P7 report/contact link). Both are user decisions (D31 P14: a handle plus a dedicated email; the date the
// user publishes the terms), not code decisions, so only the lead edits these values.
// The contact is set; the publication date stays null until launch. Every consumer omits the line of a null value instead
// of inventing one, and a public release with any null value is blocked at W6 Release Readiness (lead R4 kickoff L3, lead
// review R4-L13).
export interface OperatorContact {
  readonly handle: string | null;
  readonly email: string | null;
}

export const OPERATOR_CONTACT: OperatorContact = Object.freeze({ handle: 'Danto7632', email: 'iskdanto@gmail.com' });

/** ISO date (YYYY-MM-DD) the current terms and privacy notice were published; null = not published yet. */
export const LEGAL_PUBLISHED: string | null = null;

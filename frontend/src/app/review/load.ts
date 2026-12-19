// Lazy pieces of the review screens (same-folder import() only — lint). The ai half is shared by V-02 and SH-02 and
// is fetched once per page; a failed fetch is forgotten so the next call tries again (the composition.ts rule).
import type { ReviewServices } from './services';

let services: Promise<ReviewServices> | null = null;

export function loadReviewServices(): Promise<ReviewServices> {
  services ??= import('./review-services').then(
    (m) => m.reviewServices,
    (e: unknown) => {
      services = null;
      throw e;
    },
  );
  return services;
}

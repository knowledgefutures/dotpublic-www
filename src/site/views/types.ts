import type { Site } from "../model.ts";

/** What every view needs besides its route. */
export type Ctx = {
  site: Site;
  /** The published version the page is built from; null for an admin preview of drafts. */
  version: { semver: string; hash: string } | null;
  collection: string;
  /** underlay.org, for links to records and versions. */
  underlayWeb: string;
  /** The host search engines should treat as the site's (CANONICAL_URL). */
  canonical: string;
  /** Fingerprinted asset URLs from the Vite manifest. */
  assets: { css: string; js: string };
};

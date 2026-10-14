import { SITE_URL } from "../lib/site.ts";

// Staging builds (any SITE_URL that isn't the real one) ask not to be indexed.
export const GET = () =>
  new Response(
    SITE_URL === "https://dotpublic.org"
      ? `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`
      : "User-agent: *\nDisallow: /\n",
    {
      headers: { "content-type": "text/plain; charset=utf-8" },
    },
  );

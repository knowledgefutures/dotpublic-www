# dotPublic www

This is the code for [www.dotpublic.org](https://www.dotpublic.org), the website of
dotPublic, and for the editing tool its team uses to maintain it. Both run in a single
Cloudflare Worker. It is built and hosted by [Knowledge Futures](https://www.knowledgefutures.org).

The site's content is stored in the Underlay collection
[`dotpublic/www`](https://www.underlay.org/dotpublic/www), which keeps a version history of
each page, standard, news item, and image. Editors make changes in the admin and publish
them to the site. Publishing doesn't change the collection by itself: a separate push sends
published changes to Underlay as a new version, either by hand (the default) or nightly.

The site is meant to meet the dotPublic Standards that it publishes. In practice, that means:

- Each page shows who edited it, what part people and AI tools played, and which record and
  collection version it was built from.
- Each page has a public history built from the collection's versions.
- The public site sets no cookies, runs no analytics, and loads nothing from other sites.

Other hosts redirect to www.dotpublic.org: dotpublic.org, dotpublic-www.kfutures.org, and
dotpublic.knowledgefutures.org.

## How it works

The Worker keeps content in Cloudflare D1, in three tables:

- `drafts`: changes editors have saved but not published.
- `records`: what the public site shows.
- `underlay`: the hash of each record in the collection's latest version.

**Public pages** are rendered on the server with Hono JSX. The only client-side script is
one small file. Rendered pages are cached at the edge under a key made of the latest
release, the collection version, and the Worker version. Publishing, pushing, or deploying
changes the key, so the cache never needs purging.

**The admin** at `/admin` is a React single-page app. Editors sign in with KF Auth, and the
`users` table sets what each person can do.

- Admins add people by email in Users. KF Auth emails each one an invitation with a link
  that works once, for 14 days, and creates their KF account if they don't have one
  (`src/worker/invitations.ts`). This needs "Allow invitations" on for the `dotpublic_www`
  client in the KF Console. Without it, the admin shows a sign-in link to send by hand.
- Editors save drafts and can preview the site with them applied.
- Publishing requires a note explaining the change. The chosen drafts go live together as
  one release. A new page isn't selected by default, so it goes live only when someone
  chooses it.
- Undo (on a publish in History) and Unpublish (in a page's menu) are also publishes. The
  site goes back to how it was, and the removed content becomes a draft again. If this
  happens before a push, Underlay never sees the change. If it happens after, the next push
  sends the removal or the earlier version.
- Push sends everything published since the last push to Underlay as one version. An admin
  chooses on the Underlay screen whether this happens by hand or nightly.
- Edit forms are generated from the collection's schemas in `src/shared/schema.ts`, so a new
  field or record type doesn't need new admin code.

**Pulling from Underlay** happens nightly and from "Check Underlay" in the admin. It brings
in versions that were pushed from elsewhere. Records changed in the admin and not yet pushed
are left as they are and reported as conflicts. Pulled records are checked against the
site's own schemas, and any that don't fit are also held back as conflicts. A pull also
downloads any files that R2 doesn't have yet.

**Images and files** are stored in R2 under their SHA-256 hash. Resized AVIF, WebP, and
PNG or JPEG versions of images are made on first request with Cloudflare's Images binding and
saved to R2. Uploaded files are served in a sandbox, so they can't run as part of the site.
Types a browser could run, such as HTML or JavaScript, are always served as downloads.

## Repository layout

- `src/worker/`: the Worker.
  - `index.ts`: routes
  - `public.ts`: pages, the cache, files, and images
  - `admin.ts`: the admin API
  - `auth.ts`: sign-in with KF Auth
  - `publish.ts`: publishing (drafts to the site) and pushing (the site to Underlay)
  - `sync.ts`, `underlay.ts`: pulling from Underlay, and the Underlay client
  - `mirror.ts`, `db/`: the D1 tables
- `src/site/`: the public site.
  - `model.ts`: routes, languages, links, Markdown, and images, built from records
  - `render.tsx` and `views/`: the HTML
  - `history.ts`: history pages
  - `client/`: the site's CSS and its one script
- `src/admin/`: the admin app. `form.tsx` builds forms from the schemas.
- `src/shared/`: the content model (`schema.ts`), record types, interface strings, and
  canonical JSON and record hashes.
- `docs/collection-readme.md`: the README shown for the collection on underlay.org. Edit it
  here, then set it with `POST /api/collections/dotpublic/www/metadata` and
  `{"readme": …}`. This creates a new patch version.
- `import/`: the scripts that imported the content from the earlier dotpublic.org (a scraper,
  an extractor, and a checker), along with the snapshots they read. `report.md` lists what
  the import found and fixed.
  - `pnpm import:extract` regenerates `import/out/` from the 2026-10-14 snapshot. The
    render tests use this output.
  - `snapshot-2026-11-23` is the final snapshot, taken after dotPublic stopped editing the
    earlier site. `reimport.ts` turns it into drafts against the published records. It
    brings over what dotPublic asked for: the five current standards, every English page,
    and the top-level pages in Irish and Spanish.

## Development

```
cp .dev.vars.example .dev.vars   # then fill in UNDERLAY_API_KEY and SESSION_SECRET
pnpm install
pnpm db:migrate:local
pnpm dev                         # vite build, then wrangler dev on port 4760
# load the collection into the local database:
curl "http://localhost:4760/__scheduled?cron=30+3+*+*+*"   # needs wrangler dev --test-scheduled
pnpm check                       # build, type check, lint, and tests
```

Signing in needs KF Auth. To work locally, either add yourself to the `users` table and
sign a session cookie with your `SESSION_SECRET`, or point `OIDC_ISSUER_URL` at a local
copy of KF Auth.

## Fonts

The site uses two subsets of `public/fonts/InterVariable.woff2`. The admin uses the full
file, for its alternate glyphs.

- `Inter-latin.woff2` is preloaded on every page.
- `Inter-cyrillic.woff2` is only downloaded for pages that contain Cyrillic text.

To regenerate them (this needs fontTools with brotli):

```
F=kern,liga,calt,ccmp,locl,mark,mkmk,rvrn,case
pyftsubset public/fonts/InterVariable.woff2 --layout-features=$F --flavor=woff2 \
  --output-file=public/fonts/Inter-latin.woff2 \
  --unicodes=U+0000-00FF,U+0100-017F,U+0131,U+0152-0153,U+0218-021B,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0300-036F,U+2000-206F,U+20AC,U+2122,U+2190-2193,U+2212,U+2215,U+FEFF,U+FFFD
pyftsubset public/fonts/InterVariable.woff2 --layout-features=$F --flavor=woff2 \
  --output-file=public/fonts/Inter-cyrillic.woff2 --unicodes=U+0400-04FF,U+0300-036F
```

The ranges match the `unicode-range` values in `src/site/client/site.css`. Fonts are cached
for a year under their file name, so a changed subset needs a new file name.

## Deployment

```
pnpm db:migrate:remote           # when there are new migrations
pnpm deploy                      # vite build && wrangler deploy
```

Secrets are set with `wrangler secret put`:

- `UNDERLAY_API_KEY`: a key that can write to `dotpublic/www`.
- `SESSION_SECRET`: signs session cookies.
- `OIDC_CLIENT_SECRET`: the secret of the `dotpublic_www` OAuth client in the KF Console.
  The Console shows it once, when the client is created or its secret is rotated.
- `BOOTSTRAP_ADMIN_EMAILS` (optional): comma-separated addresses that become admins when
  they sign in.

Changing `src/shared/schema.ts` changes the content model. The next push sends the new
schemas, and Underlay checks every record against them.

## License

The code is released under the [MIT License](LICENSE). The site's content, including the
snapshots of the earlier dotpublic.org in `import/`, belongs to dotPublic and isn't covered
by this license. Neither are dotPublic's logos in `public/img/` or the Open Collective
button there. The Inter and Atkinson Hyperlegible fonts are under the SIL Open Font License.

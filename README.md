# dotPublic www

The dotpublic.org website and its editing tool, in one Cloudflare Worker. Every word and
image on the site is kept, versioned, in the Underlay collection
[`dotpublic/www`](https://www.underlay.org/dotpublic/www). Editors change it through the
admin: publishing updates the site, and pushing sends what's published to the collection as
a new version (by hand by default, or nightly). The site has to meet the
dotPublic Standards it publishes: see `planning/dotpublic/www/standards.md` in kf-meta.
For the architecture, see `planning/dotpublic/www/architecture.md` there.

Live: https://dotpublic-www.kfutures.org (Worker `dotpublic-www`; dotpublic.org still
serves the earlier site). The first host, dotpublic.knowledgefutures.org, redirects there.

## How it works

- **Content has three states in D1:**
  - drafts: editors' unpublished edits
  - records: what the site shows
  - underlay: what's in the collection's head, by hash
- **Public pages** are server-rendered HTML from Hono JSX, with no client framework.
  - Each page is rendered from `records`.
  - It's cached at the edge under the latest release, the Underlay head and the Worker's
    version. A publish, a push or a deploy is a new cache key, so nothing needs purging.
  - Every page shows its editor, its AI and human disclosure, the record and hash it's
    built from, and the Underlay version it's in (or that it isn't yet).
  - It links to a history page: each publish, why, and its Underlay version.
- **The admin** is at `/admin`: a React SPA, signed in with KF Auth.
  - Editors save drafts and preview the site with them applied.
  - **Publish** takes a note saying why, and puts the drafts on the site at once, as a
    release. No network.
  - **Push** sends everything published since the last push to Underlay as one version.
    It's by hand (the default) or nightly, as an admin chooses on the Underlay screen.
  - Forms are generated from the collection's schemas (`src/shared/schema.ts`), so a new
    field or type is editable without new admin code.
- **Pull:** the nightly cron and "Check Underlay" bring in versions pushed from elsewhere,
  leaving records changed here and not yet pushed alone (they're reported as conflicts).
  They also fetch any files R2 lacks.
- **Images:** originals live in R2 by SHA-256. Resized AVIF, WebP and PNG/JPEG variants
  are made on first request with the Images binding and kept in R2.

## Layout

- `src/worker/`: the Worker.
  - `index.ts`: routes
  - `public.ts`: pages, cache, files, images
  - `admin.ts`: the admin API
  - `auth.ts`: KF Auth
  - `publish.ts`: publish (drafts → site) and push (site → Underlay)
  - `sync.ts`, `underlay.ts`: pulling from Underlay, and its client
  - `mirror.ts`, `db/`: D1
- `src/site/`: the public site.
  - `model.ts`: routes, languages, links, Markdown and images, from records
  - `render.tsx` and `views/`: the HTML
  - `history.ts`: history pages
  - `client/`: its CSS and its one small script
- `src/admin/`: the admin SPA. `form.tsx` builds forms from schemas.
- `src/shared/`: the content model (`schema.ts`), record types, interface strings, and
  canonical JSON and record hashes.
- `docs/collection-readme.md`: the collection's README on underlay.org (its
  `metadata.readme`). Edit it here, then set it with
  `POST /api/collections/dotpublic/www/metadata` `{"readme": …}`. That makes a new
  patch version.
- `import/`: how the collection's content came from the earlier dotpublic.org (the
  scraper, extractor and checker, and their snapshots). `pnpm import:extract`
  regenerates `import/out/` from the 2026-10-14 snapshot, which the render tests use.
  - `snapshot-2026-11-23` is the final one, taken after dotPublic locked their site for
    the move. `reimport.ts` turns its extraction into drafts against the published
    records (from D1), with what dotPublic asked to bring over: the five current
    standards, every English page, and only the top-level pages in Irish and Spanish.

## Develop

```
cp .dev.vars.example .dev.vars   # then fill in UNDERLAY_API_KEY and SESSION_SECRET
pnpm install
pnpm db:migrate:local
pnpm dev                         # vite build, then wrangler dev on :4760
# load the collection into the local D1:
curl "http://localhost:4760/__scheduled?cron=30+3+*+*+*"   # needs wrangler dev --test-scheduled
pnpm check                       # build, types, lint, tests
```

Sign-in needs KF Auth. Locally, add yourself to the `users` table and sign a session
cookie with your `SESSION_SECRET`, or point `OIDC_ISSUER_URL` at a local kf-auth.

## Deploy

```
pnpm db:migrate:remote           # when there are new migrations
pnpm deploy                      # vite build && wrangler deploy
```

Secrets (`wrangler secret put`): `UNDERLAY_API_KEY` (writes to `dotpublic/www`),
`SESSION_SECRET`, and `OIDC_CLIENT_SECRET`. The last is the secret of the `dotpublic_www`
OAuth client in the KF Console (staff → OAuth clients), shown once when the client is
created or rotated.

Changing `src/shared/schema.ts` changes the content model. The next publish sends the new
type set, and Underlay checks every record against it.

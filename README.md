# dotPublic www

The dotpublic.org website and its editing tool, in one Cloudflare Worker. Every word and
image on the site comes from the Underlay collection
[`dotpublic/www`](https://www.underlay.org/dotpublic/www). Editors change it through the
admin, and each publish is a new version of the collection. The site has to meet the
dotPublic Standards it publishes: see `planning/dotpublic/www/standards.md` in kf-meta.
For the architecture, see `planning/dotpublic/www/architecture.md` there.

Live: https://dotpublic.knowledgefutures.org (Worker `dotpublic-www`; dotpublic.org still
serves the earlier site).

## How it works

- **Public pages** are server-rendered HTML from Hono JSX, with no client framework.
  - Each page is rendered from a D1 mirror of the collection's latest version.
  - It's cached at the edge under that version and this build. A publish or a deploy is a
    new cache key, so nothing needs purging.
  - Every page shows the version, record and hash it was built from, and links to a
    history page with each change and why it was made.
- **The admin** is at `/admin`: a React SPA, signed in with KF Auth.
  - Editors save drafts in D1 and preview the site with them applied.
  - Publish takes a note saying why. It pushes a new version to Underlay and mirrors it
    into D1; the page changes as soon as the push commits.
  - Forms are generated from the collection's schemas (`src/shared/schema.ts`), so a new
    field or type is editable without new admin code.
- **Sync:** the nightly cron and "Check Underlay now" pull versions pushed from anywhere
  else, and fetch any files R2 lacks.
- **Images:** originals live in R2 by SHA-256. Resized AVIF, WebP and PNG/JPEG variants
  are made on first request with the Images binding and kept in R2.

## Layout

- `src/worker/`: the Worker.
  - `index.ts`: routes
  - `public.ts`: pages, cache, files, images
  - `admin.ts`: the admin API
  - `auth.ts`: KF Auth
  - `sync.ts`, `publish.ts`, `underlay.ts`: Underlay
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
- `import/`: how the collection's first version was made from the earlier dotpublic.org
  (the 2026-10-14 snapshot, scraper, extractor and checker). `pnpm import:extract`
  regenerates `import/out/`, which the render tests use.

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

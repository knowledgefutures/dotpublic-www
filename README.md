# dotPublic www

The dotpublic.org website, rebuilt on Underlay. The site's content lives in the Underlay
collection `dotpublic/www`, and the public site is built from it. The site has to meet the
dotPublic Standards it publishes: see `planning/dotpublic/www/standards.md` in kf-meta.
For architecture, see `conventions/stack.md` in kf-meta.

## Layout

- `import/snapshot-2026-10-14/`: the live site as scraped on 2026-10-14 (pages, images,
  feeds, `manifest.json` with each file's SHA-256). The import's source, kept for
  provenance. Don't edit it.
- `tools/scrape.py`: makes a snapshot. `pnpm import:scrape`.
- `tools/schema.ts`: the collection's types (JSON Schema, draft-07).
- `tools/extract.ts`: snapshot → collection. `pnpm import:extract`.
- `tools/check.ts`: validates a collection against the schemas, checks every reference
  resolves, and checks no page text was dropped. `pnpm collection:check`, or
  `node tools/check.ts collection import/snapshot-2026-10-14` for the text check too.
- `collection/`: the built collection, ready to push.
  - `schemas.json`: the type set
  - `records.ndjson`: the records
  - `files.json`: file hash → path, for the files records reference
  - `metadata.json`: the collection's metadata
  - `report.md`: what the import found and fixed

## The collection

There are two kinds of record.

**Documents** have one record per locale, with id `<key>@<locale>`, and `translationOf`
pointing at the English record. A translation that's older than the English page is marked
`translationStatus: "outdated"`.

| Type | What it holds |
|------|---------------|
| `Page` | A page: its route, title, layout and ordered `Section` ids |
| `Section` | A part of a page: heading and Markdown body, or a list of people |
| `Standard` | One of the nine standards: summary, body, requirements, the instruments it cites and the organisations working in the area |
| `NewsItem` | A news or Voices piece |
| `SiteSettings` | Navigation, footer, languages, partners, interface strings |

**Entities** have one record each, shared by every language.

| Type | What it holds |
|------|---------------|
| `Person` | A person, with role and bio by locale |
| `Organization` | An organisation |
| `Instrument` | A law, regulation or standard the standards cite |
| `Asset` | An image, referencing its file by hash, with required alt text |

Every document record carries `provenance`:

- `editedBy` and `updated`
- `collaboration`: AI/human involvement, task by task
- `changeNote`: why it changed
- `source`: where its content came from

A locale is any BCP 47 tag, so adding a language is adding records, not changing the schema.

## The site

A static Astro site, built from the published collection. Every page, in every language,
comes from records. Templates hold layout and nothing else, except the draft About this
site page, which waits on dotPublic's approval and then moves into the collection.

```
pnpm build         # load the collection from Underlay, make the images, build, check
pnpm build:local   # the same from ./collection, before it's pushed
pnpm preview       # serve dist/
pnpm test          # unit tests (after pnpm data)
pnpm typecheck     # astro check
```

The build has three steps:

1. **`scripts/load-collection.ts`** reads the version, its records, its files and every
   record's history into `.collection/`. It uses `UNDERLAY_API_KEY` from `.env.local`
   while the collection is private.
2. **`scripts/images.ts`** makes resized AVIF, WebP and PNG/JPEG variants in
   `public/media/`. It also keeps each original at its old `/img/` path.
3. **`astro build`** renders the site. `scripts/check-dist.ts` then fails the build on:
   - anything loaded from another origin
   - inline script or style (the CSP forbids both)
   - a broken internal link
   - an image without alt text
   - a page over 800 KB

Each page ends with its provenance:

- who edited it, and when
- its AI and human disclosure
- the collection version and record it was built from, with the record's hash
- a link to its history page

The history page lists every version in which the page or one of its sections changed,
with the version note, the change note and a word diff.

Languages: the menu lists `SiteSettings.languages`. Interface strings come from each
language's `SiteSettings.strings`, falling back to English and then `src/lib/strings.ts`.
A translation of an earlier English page (`translationStatus: "outdated"`) tells readers
so and links to the current English page.

Hosting: `public/_headers` sets the CSP and security headers, and `public/_redirects` the
old URLs, both for Cloudflare Pages. `SITE_URL` sets the canonical host. Any value other
than `https://dotpublic.org` makes robots.txt disallow everything, which is what staging
wants.

## Pushing

`pnpm collection:push --message "…"` pushes `collection/` to `dotpublic/www` on
www.underlay.org as a new version. It reads `.env.local` (gitignored):

```
UNDERLAY_API_URL=https://www.underlay.org
UNDERLAY_API_KEY=ul_…
```

Add `--dry-run` to see what it would send without sending it. The push makes the
collection match the directory, deleting records the directory doesn't have.

## Status

`dotpublic/www` v1.1.0 is on www.underlay.org (private): the 2026-10-14 import, 612 records
and 32 files. The site builds from it (151 pages) but isn't deployed. The admin isn't
built yet. Plan: `planning/dotpublic/www/_open.md`
in kf-meta.

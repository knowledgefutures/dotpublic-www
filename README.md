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

`dotpublic/www` v1.0.0 is on www.underlay.org (private): the 2026-10-14 import, 612 records
and 32 files. The site and admin aren't built yet. Plan: `planning/dotpublic/www/_open.md`
in kf-meta.

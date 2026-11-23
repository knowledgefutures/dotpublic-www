# dotPublic website

The content of [dotpublic.org](https://dotpublic.org) as open, versioned data: every page,
the nine [dotPublic Standards](https://dotpublic.org/standards/), news, people, and the
organisations and laws the standards cite, in every language the site is published in.

The website is built from this collection and nothing else. Each page on the site names
the version and the record it was built from, and links to its history here. So anyone
can check that what they read is what was published, and see what changed, when, and why.
That's the dotPublic Provenance standard, applied to dotPublic's own site.

- **Publisher:** dotPublic
- **Maintained by:** [Knowledge Futures](https://www.knowledgefutures.org), which builds
  and hosts the site
- **Languages:** English, Irish (Gaeilge), Spanish (Español)

## How it changes

dotPublic's editors change the site in its admin. Each publish is one new version of this
collection, with a note saying why things changed. Nothing reaches the site without first
being a version here. The version log is the site's edit history.

## What's in it

Records are of nine types. **Documents** have one record per language, with an id of the
form `<key>@<language>`, such as `provenance@ga`. A translation is its own record with its
own editor and its own disclosure, and its `translationOf` points at the English one.

| Type | One record is |
|------|---------------|
| `Page` | A page: its path, title, layout, and its sections in order |
| `Section` | A part of a page: a heading and Markdown text, or a list of people |
| `Standard` | One of the nine standards: its summary, text, example requirements, the laws and standards that inform it, and the organisations working in the area |
| `NewsItem` | A news story or a Voices piece |
| `SiteSettings` | One language's navigation, footer, languages and interface labels |

**Entities** have one record each, shared by every language.

| Type | One record is |
|------|---------------|
| `Person` | A member of the team or an advisor, with role and biography by language |
| `Organization` | An organisation, cited by the standards or a partner |
| `Instrument` | A law, regulation or technical standard the standards cite |
| `Asset` | An image. The file is held here by its SHA-256 and attached with `{"$asset": "ul:asset:<sha256>", "mediaType", "fileName"}`, with alt text in each language. |

References between records are ids. A standard's `instruments` are `Instrument` ids, for
example, so an organisation or law cited by several standards is one record. Long text is
[CommonMark](https://commonmark.org) Markdown. Each type's JSON Schema is part of every
version. Fields marked `x-ref` are references, `x-markdown` is Markdown, and `x-system` is
set on publish.

## Provenance

Every document carries a `provenance` object:

- `editedBy` (a `Person`) and `editedByName`: who last published it
- `updated`: when it was last published
- `changeNote`: why it last changed
- `collaboration`: what AI and human involvement it declares, task by task (for example
  `{"task": "translation", "by": "ai"}`). Absent means nothing was declared, which isn't
  the same as no involvement.
- `source`, on records from the original import: the page it came from on the earlier
  dotpublic.org, when it was retrieved, and the SHA-256 of that page

Translations that follow an earlier version of the English page are marked
`translationStatus: "outdated"`, and the site tells readers so.

## Where it came from

Version 1.0.0 is an import of the earlier dotpublic.org, scraped on 14 October 2026, because
its original source wasn't available. The scraper and the extractor were written by
Knowledge Futures with AI assistance (Claude Code). They copied the site's text and images
unchanged, apart from a handful of fixes listed in the import report: a missing alt text,
and stray characters in two headings. The snapshot, tools and report are kept under `import/` in the site's code repository,
`knowledgefutures/dotpublic-www`, which isn't public yet. Each imported record's
`provenance.source` already names the page it came from and that page's SHA-256.

Version 1.1.0 corrects an import mistake: 33 sections had the old site's "Edited by…"
line copied into their text. Version 2.0.0 adds the About this site page and the schema
hints the admin uses.

## Using the data

The collection follows the Underlay protocol, version 2. For example:

- every record in the latest version, as NDJSON:
  `GET https://www.underlay.org/api/collections/dotpublic/www/versions/latest/records.ndjson`
- one record:
  `GET …/versions/latest/records/Standard/provenance@en`
- a record's history across versions:
  `GET …/records/Standard/provenance@en/history`
- what changed between two versions:
  `GET …/versions/2.0.0/diff?from=1.1.0`
- the whole version as a tarball, with files:
  `GET …/export?version=latest`

Questions and corrections: [info@dotpublic.org](mailto:info@dotpublic.org).

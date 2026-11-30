# dotPublic website

The content of [www.dotpublic.org](https://www.dotpublic.org) as versioned data: its pages,
the [dotPublic Standards](https://www.dotpublic.org/standards/), news, people, and the
organisations and laws the standards cite, in each language the site is published in.

The website is built from this collection. Each page on the site names the record it was
built from and the version that record is in, and links to its history here. Anyone can use
this to check a page against what was published and to see what changed, when, and why.

- **Publisher:** dotPublic
- **Maintained by:** [Knowledge Futures](https://www.knowledgefutures.org), which builds
  and hosts the site
- **Languages:** English, Irish (Gaeilge), Spanish (Español)
- **Code:** [knowledgefutures/dotpublic-www](https://github.com/knowledgefutures/dotpublic-www)

## How it changes

dotPublic's editors change the site in its admin. Publishing puts changes on the site
straight away, with a note explaining why. Published changes are then pushed here as a new
version, either by hand or nightly. A change that has been published but not yet pushed is
marked on its page as not yet in a version. The version log here is the site's edit history.

## What's in it

There are nine record types. **Documents** have one record per language, with an id of the
form `<key>@<language>`, such as `funding@ga`. A translation is a separate record with
its own editor and disclosure, and its `translationOf` field points to the English record.

| Type | One record is |
|------|---------------|
| `Page` | A page: its path, title, layout, and its sections in order |
| `Section` | Part of a page: a heading and Markdown text, or a list of people |
| `Standard` | One of the standards: its summary, text, example requirements, the laws and standards that inform it, and the organisations working in the area |
| `NewsItem` | A news story or a Voices piece |
| `SiteSettings` | One language's navigation, footer, languages, and interface labels |

**Entities** have one record each, shared by all languages.

| Type | One record is |
|------|---------------|
| `Person` | A member of the team or an advisor, with their role and biography in each language |
| `Organization` | An organisation cited by the standards, or a partner |
| `Instrument` | A law, regulation, or technical standard cited by the standards |
| `Asset` | An image. The file is stored here under its SHA-256 and attached with `{"$asset": "ul:asset:<sha256>", "mediaType", "fileName"}`, with alt text in each language. |

Records refer to each other by id. For example, a standard's `instruments` are `Instrument`
ids, so a law cited by several standards is a single record. Long text is
[CommonMark](https://commonmark.org) Markdown. Each version includes the JSON Schema for each
type. In the schemas, `x-ref` marks a reference, `x-markdown` marks Markdown, and `x-system`
marks a field set on publish.

## Provenance

Each document has a `provenance` object:

- `editedBy` (a `Person`) and `editedByName`: who last published it
- `updated`: when it was last published
- `changeNote`: why it last changed
- `collaboration`: the AI and human involvement declared for it, task by task (for example
  `{"task": "translation", "by": "ai"}`). If it's absent, nothing was declared, which
  doesn't mean there was no involvement.
- `source`, on records from the original import: the page on the earlier dotpublic.org it
  came from, when that page was retrieved, and its SHA-256

A translation based on an earlier version of the English page is marked
`translationStatus: "outdated"`, and the site shows readers a notice saying so.

## History

- **1.0.0** imported the earlier dotpublic.org, scraped on 14 October 2026, because the
  site's original source files weren't available. Knowledge Futures wrote the scraper and
  extractor with AI assistance (Claude Code). They copied the site's text and images
  unchanged, apart from a few fixes listed in the import report: one missing alt text, and
  stray characters in two headings.
- **1.1.0** fixed an import mistake: 33 sections had the earlier site's "Edited by…" line
  copied into their text.
- **2.0.0** added the About this site page and the schema hints the admin uses.
- **3.0.0** brought in dotPublic's final edits to the earlier site, from a second snapshot
  taken on 23 November 2026, and reduced the standards from nine to five.

The snapshots, the import tools, and the import report are in the `import/` folder of the
site's code repository. Each imported record's `provenance.source` names the page it came
from and that page's SHA-256.

## Using the data

The collection follows version 2 of the Underlay protocol. For example:

- every record in the latest version, as NDJSON:
  `GET https://www.underlay.org/api/collections/dotpublic/www/versions/latest/records.ndjson`
- one record:
  `GET …/versions/latest/records/Standard/accountability@en`
- a record's history across versions:
  `GET …/records/Standard/accountability@en/history`
- what changed between two versions:
  `GET …/versions/3.0.0/diff?from=2.0.2`
- the whole version as a tarball, with files:
  `GET …/export?version=latest`

Questions and corrections: [info@dotpublic.org](mailto:info@dotpublic.org).

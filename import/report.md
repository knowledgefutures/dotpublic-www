# Import report

From the dotpublic.org snapshot retrieved 2026-10-14T19:43:22Z, by `tools/extract.ts`.

Records: 612 (Asset 32, Instrument 71, NewsItem 9, Organization 189, Page 36, Person 27, Section 218, SiteSettings 3, Standard 27). Files: 32.

## Notes

- People: 27 from /people/
- /news/2026-04-02-tcd-research-collaboration/: slug says 2026-04-02 but the listing dates it 2026-06-02; kept the listing's date
- /ga/funding/: 17 sections against 5 in English, with different headings; marked outdated, sections not linked to the English ones
- /ga/news/2026-04-02-tcd-research-collaboration/: slug says 2026-04-02 but the listing dates it 2026-06-02; kept the listing's date
- /ga/partners/: 4 sections against 7 in English, with different headings; marked outdated, sections not linked to the English ones
- /ga/terms-of-use/: 12 sections against 14 in English, with different headings; marked outdated, sections not linked to the English ones
- /es/funding/: 17 sections against 5 in English, with different headings; marked outdated, sections not linked to the English ones
- /es/partners/: 4 sections against 7 in English, with different headings; marked outdated, sections not linked to the English ones
- /es/privacy-policy/: 8 sections against 8 in English, with different headings; marked outdated, sections not linked to the English ones
- /es/terms-of-use/: 12 sections against 14 in English, with different headings; marked outdated, sections not linked to the English ones

## Fixes made on import

- /standards/accountability/: heading "Standards, regulations, and laws informing this work--" had a stray "--"; dropped
- /standards/interoperability/: heading "Organisations working in this area**" had stray asterisks; dropped
- /ga/: footer logo /img/logo-sense-about-science.png had empty alt text and aria-label; uses "Sense about Science"
- /es/: footer logo /img/logo-sense-about-science.png had empty alt text and aria-label; uses "Sense about Science"

## Not imported as records

- /news/news/ (generated: a category listing)
- /news/voices/ (generated: a category listing)
- /ga/news/news/ (generated: a category listing)
- /ga/news/voices/ (generated: a category listing)
- /es/news/voices/ (generated: a category listing)
- The news listings' cards (generated from NewsItem records)
- Fonts, CSS and scripts (the site's code, not its content)
- The Open Collective donate image (a third-party request; the rebuild draws its own button)

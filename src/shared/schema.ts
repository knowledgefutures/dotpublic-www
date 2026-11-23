// The dotpublic/www collection's type set: slug → JSON Schema (draft-07), as Underlay
// takes it in a push (`schemas`, protocol §5 and §11.4).
//
// Two kinds of record:
//
// - Documents (Page, Section, Standard, NewsItem, SiteSettings) are one record per
//   locale, id `<key>@<locale>`. A translation is its own act with its own editor and
//   its own AI/human disclosure, so it gets its own record, history and provenance.
//   `translationOf` points from a ga/es record to the en one.
// - Entities (Person, Organization, Instrument, Asset) are one record each, shared by
//   every locale. The few short strings on them that get translated are LocalizedText.
//
// References between records are plain ids of the named type. Long text is Markdown.
// Granularity is meant to grow: a Markdown field that the team wants to edit as parts
// becomes structured fields or its own type in a later version.
//
// The admin builds its forms from these schemas, guided by three `x-` keywords that
// JSON Schema validation ignores (protocol §5.1):
//   x-ref: "<Type>"   the string is the id of a record of that type
//   x-markdown: true  the string is Markdown, edited with a preview
//   x-system: true    set by the system on publish, not by editors
//
// Changing this file changes the content model. The Worker sends the new type set with
// the next publish, and Underlay checks every record against it.

// The languages the site has today. The schema doesn't fix the list: a locale is any
// BCP 47 language tag, so adding a language is adding records, not changing types.
const LOCALES = ["en", "ga", "es"] as const;
export type Locale = (typeof LOCALES)[number];
const LOCALE_PATTERN = "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$";

const id = { type: "string", minLength: 1 };
const ref = (type: string) => ({ type: "string", minLength: 1, "x-ref": type });
const system = <T extends object>(s: T) => ({ ...s, "x-system": true });
const text = { type: "string" };
const nonEmpty = { type: "string", minLength: 1 };
const markdown = { type: "string", "x-markdown": true };
const date = { type: "string", format: "date" };
const locale = { type: "string", pattern: LOCALE_PATTERN, description: "BCP 47 language tag" };
const route = {
  type: "string",
  pattern: "^/",
  description: "Path without the locale prefix, e.g. /standards/provenance/",
};
const href = {
  type: "string",
  minLength: 1,
  description: "A URL, or a site path including any locale prefix",
};

const localizedText = {
  type: "object",
  description: "Locale → text",
  patternProperties: { [LOCALE_PATTERN]: text },
  additionalProperties: false,
};

const link = {
  type: "object",
  required: ["label", "href"],
  properties: { label: nonEmpty, href },
  additionalProperties: false,
};

// What the page says about how it was made, carried on every document record. The
// fields are the ones the Eleventy site's provenance line used (see standards.md
// §Provenance); `collaboration` absent means nothing was declared, which is not the same
// as declaring no AI involvement.
const provenance = {
  type: "object",
  properties: {
    editedBy: system(ref("Person")),
    editedByName: system(nonEmpty),
    updated: system(date),
    collaboration: {
      type: "array",
      items: {
        type: "object",
        required: ["task", "by"],
        properties: {
          task: {
            type: "string",
            description: "code | translation | review, or another task the team names",
          },
          by: { enum: ["human", "ai"] },
        },
        additionalProperties: false,
      },
    },
    changeNote: system({
      ...text,
      description: "Why this version changed; required by the admin on publish",
    }),
    source: system({
      type: "object",
      description: "Where this record's content came from when it entered the collection",
      required: ["url", "retrieved"],
      properties: {
        url: { type: "string", format: "uri" },
        retrieved: { type: "string", format: "date-time" },
        sha256: { type: "string", pattern: "^[0-9a-f]{64}$" },
        note: text,
      },
      additionalProperties: false,
    }),
  },
  additionalProperties: false,
};

const document = (required: string[], properties: Record<string, unknown>) => ({
  type: "object",
  required: ["locale", "provenance", ...required],
  properties: {
    locale,
    translationOf: { ...id, description: "The en record this translates" },
    translationStatus: {
      enum: ["current", "outdated"],
      description: "outdated: translates an earlier version of the en record",
    },
    provenance,
    ...properties,
  },
  additionalProperties: false,
});

/** An organisation as a standard lists it. */
const organisationEntry = {
  type: "object",
  required: ["organization"],
  properties: {
    organization: ref("Organization"),
    label: {
      ...markdown,
      description: "How the entry reads when it's more than the name, e.g. 'X and its Y project'",
    },
    descriptor: { ...text, description: "Overrides Organization.descriptor here" },
  },
  additionalProperties: false,
};

/** An Underlay asset reference (protocol v3 §2.3): the file, what it is, and its name. */
const fileRef = {
  type: "object",
  required: ["$asset"],
  properties: {
    $asset: { type: "string", pattern: "^ul:asset:[0-9a-f]{64}$" },
    mediaType: { ...text, description: "What the file is: a media type, such as image/png" },
    fileName: { ...text, description: "What a download of it is saved as" },
  },
  additionalProperties: false,
};

export const schemas = {
  Page: document(["route", "title", "layout", "sections"], {
    route,
    title: nonEmpty,
    description: text,
    layout: { enum: ["sidebar", "plain", "wide"] },
    breadcrumb: { type: "array", items: link },
    sections: { type: "array", items: ref("Section") },
    sidebar: {
      type: "object",
      properties: {
        donate: { type: "boolean" },
        about: { type: "boolean" },
        latestNews: { type: "boolean" },
      },
      additionalProperties: false,
    },
    related: { type: "array", items: link },
  }),

  Section: document(["page", "order"], {
    page: ref("Page"),
    order: { type: "integer", minimum: 0 },
    heading: text,
    level: { enum: [1, 2] },
    anchor: text,
    body: markdown,
    people: {
      type: "object",
      required: ["display", "entries"],
      properties: {
        display: { enum: ["cards", "list"] },
        entries: {
          type: "array",
          items: {
            type: "object",
            required: ["person"],
            properties: {
              person: ref("Person"),
              name: { ...text, description: "Overrides Person.name here (e.g. with a title)" },
              role: { ...text, description: "Overrides Person.role here" },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    bodyAfter: { ...markdown, description: "Text after the people list" },
  }),

  Standard: document(["slug", "order", "name", "summary"], {
    slug: nonEmpty,
    order: { type: "integer", minimum: 0 },
    name: nonEmpty,
    summary: nonEmpty,
    body: markdown,
    requirementsHeading: text,
    requirementsIntro: markdown,
    requirements: { type: "array", items: markdown },
    instrumentsHeading: text,
    instruments: { type: "array", items: ref("Instrument") },
    instrumentGroups: {
      type: "array",
      description: "Further lists of laws and standards, each under its own subheading",
      items: {
        type: "object",
        required: ["heading", "instruments"],
        properties: {
          heading: nonEmpty,
          instruments: { type: "array", items: ref("Instrument") },
        },
        additionalProperties: false,
      },
    },
    organisationsHeading: text,
    organisations: { type: "array", items: organisationEntry },
    organisationGroups: {
      type: "array",
      description: "Further lists of organisations, each under its own subheading",
      items: {
        type: "object",
        required: ["heading", "organisations"],
        properties: {
          heading: nonEmpty,
          organisations: { type: "array", items: organisationEntry },
        },
        additionalProperties: false,
      },
    },
    related: { type: "array", items: link },
  }),

  NewsItem: document(["slug", "category", "title", "body"], {
    slug: nonEmpty,
    category: { enum: ["news", "voices"] },
    tags: { type: "array", items: nonEmpty },
    date,
    title: nonEmpty,
    summary: text,
    standfirst: text,
    author: {
      type: "object",
      properties: {
        person: ref("Person"),
        name: text,
        bio: text,
        photo: ref("Asset"),
      },
      additionalProperties: false,
    },
    hero: ref("Asset"),
    body: markdown,
    boilerplate: markdown,
  }),

  SiteSettings: document(["siteName", "nav", "footerLinks", "legal"], {
    siteName: nonEmpty,
    nav: { type: "array", items: link },
    languages: {
      type: "array",
      description:
        "Every language the site is in, the current one included, each labelled in its own language",
      items: {
        type: "object",
        required: ["locale", "label"],
        properties: {
          locale,
          label: { ...nonEmpty, description: "The language's own name for itself, e.g. Gaeilge" },
          dir: { enum: ["ltr", "rtl"] },
        },
        additionalProperties: false,
      },
    },
    footerLinks: { type: "array", items: link },
    partners: {
      type: "array",
      items: {
        type: "object",
        required: ["organization"],
        properties: { organization: ref("Organization"), label: text },
        additionalProperties: false,
      },
    },
    legal: markdown,
    about: {
      type: "object",
      properties: { heading: text, body: markdown, linkLabel: text, href },
      additionalProperties: false,
    },
    donate: {
      type: "object",
      required: ["href", "label"],
      properties: { href, label: nonEmpty },
      additionalProperties: false,
    },
    newsCategories: {
      type: "array",
      items: {
        type: "object",
        required: ["slug", "label"],
        properties: { slug: { enum: ["news", "voices"] }, label: nonEmpty },
        additionalProperties: false,
      },
    },
    strings: {
      type: "object",
      additionalProperties: { type: "string" },
      description: "Interface labels, keyed by name",
    },
  }),

  Person: {
    type: "object",
    required: ["name"],
    properties: {
      name: nonEmpty,
      role: localizedText,
      bio: localizedText,
      photo: ref("Asset"),
      groups: {
        type: "array",
        items: {
          type: "object",
          required: ["group", "order"],
          properties: { group: nonEmpty, order: { type: "integer" } },
          additionalProperties: false,
        },
      },
      orcid: { type: "string", pattern: "^\\d{4}-\\d{4}-\\d{4}-\\d{3}[\\dX]$" },
      links: { type: "array", items: link },
    },
    additionalProperties: false,
  },

  Organization: {
    type: "object",
    required: ["name"],
    properties: {
      name: nonEmpty,
      url: { type: "string", format: "uri" },
      descriptor: { ...text, description: "e.g. UK-based nonprofit" },
      logo: ref("Asset"),
      ror: { type: "string", pattern: "^https://ror\\.org/0[a-z0-9]{8}$" },
    },
    additionalProperties: false,
  },

  Instrument: {
    type: "object",
    description: "A law, regulation, standard or framework the standards cite",
    required: ["issuer", "title"],
    properties: {
      issuer: nonEmpty,
      title: nonEmpty,
      url: { type: "string", format: "uri" },
      note: { ...text, description: "e.g. proposed" },
    },
    additionalProperties: false,
  },

  Asset: {
    type: "object",
    required: ["file", "mediaType", "alt"],
    properties: {
      file: fileRef,
      path: {
        type: "string",
        pattern: "^/",
        description:
          "Its path on the earlier dotpublic.org, where it had one; it's still served there",
      },
      mediaType: nonEmpty,
      bytes: { type: "integer", minimum: 0 },
      width: { type: "integer", minimum: 1 },
      height: { type: "integer", minimum: 1 },
      // Accessibility: no image without alt text. Decorative images say so explicitly.
      alt: { ...localizedText, required: ["en"], properties: { en: nonEmpty } },
      decorative: { type: "boolean" },
      credit: text,
    },
    additionalProperties: false,
  },
} as const;

export type TypeSlug = keyof typeof schemas;
export { LOCALES };

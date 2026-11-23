// The shapes of the collection's records, as TypeScript. src/shared/schema.ts is the
// source of truth; these follow it.

import type { AssetRef, LegacyFileRef } from "./asset-ref.ts";

export type Link = { label: string; href: string };
export type Localized = Record<string, string>;

export type Provenance = {
  editedBy?: string;
  editedByName?: string;
  updated?: string;
  collaboration?: { task: string; by: "human" | "ai" }[];
  changeNote?: string;
  source?: { url: string; retrieved: string; sha256?: string; note?: string };
};

type Doc = {
  locale: string;
  translationOf?: string;
  translationStatus?: "current" | "outdated";
  provenance: Provenance;
};

export type Page = Doc & {
  route: string;
  title: string;
  description?: string;
  layout: "sidebar" | "plain" | "wide";
  breadcrumb?: Link[];
  sections: string[];
  sidebar?: { donate?: boolean; about?: boolean; latestNews?: boolean };
  related?: Link[];
};

export type PeopleEntry = { person: string; name?: string; role?: string };
export type Section = Doc & {
  page: string;
  order: number;
  heading?: string;
  level?: 1 | 2;
  anchor?: string;
  body?: string;
  people?: { display: "cards" | "list"; entries: PeopleEntry[] };
  bodyAfter?: string;
};

export type OrganisationEntry = { organization: string; label?: string; descriptor?: string };

export type Standard = Doc & {
  slug: string;
  order: number;
  name: string;
  summary: string;
  body?: string;
  requirementsHeading?: string;
  requirementsIntro?: string;
  requirements?: string[];
  instrumentsHeading?: string;
  instruments?: string[];
  instrumentGroups?: { heading: string; instruments: string[] }[];
  organisationsHeading?: string;
  organisations?: OrganisationEntry[];
  organisationGroups?: { heading: string; organisations: OrganisationEntry[] }[];
  related?: Link[];
};

export type NewsItem = Doc & {
  slug: string;
  category: "news" | "voices";
  tags?: string[];
  date?: string;
  title: string;
  summary?: string;
  standfirst?: string;
  author?: { person?: string; name?: string; bio?: string; photo?: string };
  hero?: string;
  body: string;
  boilerplate?: string;
};

export type SiteSettings = Doc & {
  siteName: string;
  nav: Link[];
  languages?: { locale: string; label: string; dir?: "ltr" | "rtl" }[];
  footerLinks: Link[];
  partners?: { organization: string; label?: string }[];
  legal: string;
  about?: { heading?: string; body?: string; linkLabel?: string; href?: string };
  donate?: { href: string; label: string };
  newsCategories?: { slug: "news" | "voices"; label: string }[];
  strings?: Record<string, string>;
};

export type Person = {
  name: string;
  role?: Localized;
  bio?: Localized;
  photo?: string;
  groups?: { group: string; order: number }[];
  orcid?: string;
  links?: Link[];
};

export type Organization = {
  name: string;
  url?: string;
  descriptor?: string;
  logo?: string;
  ror?: string;
};
export type Instrument = { issuer: string; title: string; url?: string; note?: string };
export type Asset = {
  file: AssetRef | LegacyFileRef;
  path?: string;
  mediaType: string;
  bytes?: number;
  width?: number;
  height?: number;
  alt: Localized;
  decorative?: boolean;
  credit?: string;
};

export type TypeMap = {
  Page: Page;
  Section: Section;
  Standard: Standard;
  NewsItem: NewsItem;
  SiteSettings: SiteSettings;
  Person: Person;
  Organization: Organization;
  Instrument: Instrument;
  Asset: Asset;
};
export type TypeName = keyof TypeMap;
export type DocType = "Page" | "Section" | "Standard" | "NewsItem" | "SiteSettings";

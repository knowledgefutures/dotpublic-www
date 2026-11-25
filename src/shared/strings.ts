// Interface strings the site needs, in English. A language overrides any of them in its
// SiteSettings record's `strings`; one it doesn't have falls back to the English record,
// then to these, and is marked lang="en" on the page.

export const DEFAULT_STRINGS = {
  // From the live site
  latestUpdates: "Latest updates",
  seeAllUpdates: "See all updates",
  editedBy: "Edited by",
  lastUpdated: "Last updated",
  rssFeed: "RSS feed",
  rssFeedLabel: "RSS feed for dotPublic news",
  newsFilterLabel: "Filter news by type",
  newsAll: "All",
  viewToggleLabel: "Switch news view",
  gridView: "Grid view",
  listView: "List view",
  mainNavLabel: "Main navigation",
  relatedContentLabel: "Related content",
  breadcrumbLabel: "Breadcrumb",
  standardsHeading: "dotPublic Standards",
  relatedStandards: "Related standards",
  allStories: "All stories",
  articleTagsLabel: "Article tags",

  // Added by the rebuild
  skipToContent: "Skip to content",
  partners: "Partners",
  homeLabel: "dotPublic home",
  openNavigation: "Open navigation",
  closeNavigation: "Close navigation",
  language: "Language",
  languageMenuLabel: "Choose a language",
  notTranslated: "not translated; goes to the home page",
  aiTag: "AI",
  humanTag: "Human",
  source: "Source",
  sourceRecord: "record",
  version: "version",
  history: "History",
  historyOf: "History of",
  historyIntro:
    "Every change to this page's content, newest first, and why it was made. The content is kept in an Underlay collection, where each version is fixed and can be checked against its hash.",
  historyAdded: "Published",
  historyUpdated: "Changed",
  historyRemoved: "Removed",
  historyNoChanges: "No earlier versions.",
  historyPending:
    "Its latest changes are published here and go to Underlay with the next update; they're listed once they're there.",
  historyNotYet:
    "This page is published here and goes to Underlay with the next update. Its history starts then.",
  changeNote: "Why it changed",
  publishedBy: "Published by",
  inUnderlay: "In Underlay",
  notYetInUnderlay: "published here; in Underlay from the next update",
  viewRecord: "View the record",
  backToPage: "Back to the page",
  partOfPage: "Part of this page",
  reportProblem: "Report a problem with this page",
  outdatedTranslation:
    "This translation is of an earlier version of the English page, which has changed since.",
  readCurrentEnglish: "Read the current English page",
  aboutThisSite: "About this site",
  instrumentProposed: "proposed",
  donate: "Donate",
  footerPartners: "Partners",
  notFoundTitle: "Page not found",
  notFoundBody: "There's no page at this address. It may have moved.",
  goHome: "Go to the home page",
  newsPage: "Updates",
} as const;

export type StringKey = keyof typeof DEFAULT_STRINGS;

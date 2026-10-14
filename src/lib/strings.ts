// Interface strings the templates need, in English. A language overrides any of them in
// its SiteSettings record's `strings`; one that doesn't falls back to the English record,
// then to these. The ones added by the rebuild (history, source, the language menu) have
// no Irish or Spanish yet: they render in English, marked lang="en".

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
    "Every published version of this page's content, newest first. The content lives in an Underlay collection; each version is fixed and can be checked against its hash.",
  historyAdded: "Published",
  historyUpdated: "Changed",
  historyRemoved: "Removed",
  historyNoChanges: "No earlier versions.",
  historyLocal:
    "This build was made from an unpublished copy of the collection, so it has no version history.",
  changeNote: "Why it changed",
  versionMessage: "Version note",
  viewRecord: "View the record",
  compareVersions: "Compare with the previous version",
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

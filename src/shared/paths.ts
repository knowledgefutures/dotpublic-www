/** Where a document (a page, standard or news item) shows on the site; null for other records. */
export function sitePath(
  type: string,
  data: Record<string, any> | null | undefined,
): string | null {
  if (!data) return null;
  const pre = data.locale === "en" ? "" : `/${data.locale}`;
  if (type === "Page") return `${pre}${data.route}`;
  if (type === "Standard") return `${pre}/standards/${data.slug}/`;
  if (type === "NewsItem") return `${pre}/news/${data.slug}/`;
  return null;
}

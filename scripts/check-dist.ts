// Check the built site in dist/ (standards.md: Privacy, Interoperability, Accessibility).
//
// - Nothing loads from another origin: no external src, stylesheet, preload, font or
//   CSS url(). Links to other sites are fine; loading from them is not.
// - No inline <script> that runs, and no inline style, so the CSP can forbid both.
// - Every internal link and asset resolves to a file in dist/ (or a _redirects rule).
// - Every <img> has an alt attribute, and every page a lang and a <title>.
// - Pages stay under a weight budget (HTML plus the images, CSS and JS it loads).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as cheerio from "cheerio";

const DIST = "dist";
// The heaviest page is People: 27 portraits at 2x for dense screens, all lazy-loaded
// (about 650 KB worst case; the live site's was about 10 MB).
const PAGE_BUDGET = 800 * 1024;
const problems: string[] = [];
const files: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(DIST);

const redirects = new Set(
  readFileSync(join(DIST, "_redirects"), "utf8")
    .split("\n")
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => l.split(/\s+/)[0]!.replace(/\/$/, "")),
);

const resolves = (url: string) => {
  const path = decodeURIComponent(url.split("#")[0]!.split("?")[0]!);
  if (!path) return true;
  if (redirects.has(path.replace(/\/$/, ""))) return true;
  const target = join(DIST, path);
  return (
    existsSync(target) && (statSync(target).isFile() || existsSync(join(target, "index.html")))
  );
};
const external = (url: string) => /^(https?:)?\/\//.test(url);

const css = files.filter((f) => f.endsWith(".css"));
for (const f of css) {
  for (const m of readFileSync(f, "utf8").matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    const u = m[1]!;
    if (u.startsWith("data:")) continue;
    if (external(u)) problems.push(`${f}: loads ${u} from another origin`);
    else if (u.startsWith("/") && !resolves(u)) problems.push(`${f}: ${u} not found`);
  }
}

let pages = 0;
for (const f of files.filter((f) => f.endsWith(".html"))) {
  pages++;
  const page = "/" + relative(DIST, f).replace(/index\.html$/, "");
  const $ = cheerio.load(readFileSync(f, "utf8"));
  if (!$("html").attr("lang")) problems.push(`${page}: no lang on <html>`);
  if (!$("title").text().trim()) problems.push(`${page}: no <title>`);
  if ($("[style]").length)
    problems.push(`${page}: inline style attribute (${$("[style]").first().prop("tagName")})`);
  if ($("style").length) problems.push(`${page}: inline <style>`);
  $("script").each((_, s) => {
    const type = $(s).attr("type");
    if (!$(s).attr("src") && type !== "application/ld+json")
      problems.push(`${page}: inline script`);
  });
  $("img").each((_, i) => {
    if ($(i).attr("alt") === undefined)
      problems.push(`${page}: <img src="${$(i).attr("src")}"> has no alt`);
  });
  let weight = statSync(f).size;
  const loaded = new Set<string>();
  $("img[src], script[src], source[srcset], link[href]").each((_, el) => {
    const $el = $(el);
    const rel = $el.attr("rel") ?? "";
    if (el.tagName === "link" && !/stylesheet|preload|icon|modulepreload/.test(rel)) return;
    const urls =
      el.tagName === "source"
        ? ($el.attr("srcset") ?? "").split(",").map((s) => s.trim().split(" ")[0]!)
        : [$el.attr("src") ?? $el.attr("href")!];
    for (const u of urls) {
      if (external(u)) problems.push(`${page}: <${el.tagName}> loads ${u} from another origin`);
      else if (u.startsWith("/") && !resolves(u)) problems.push(`${page}: ${u} not found`);
    }
    // Weight: what a current browser fetches. For a <picture>, the largest candidate of
    // its first <source> (AVIF), not the fallback <img>.
    const inPicture =
      el.tagName === "img" && $el.parent().is("picture") && $el.siblings("source").length;
    if (el.tagName === "source") {
      if ($el.prevAll("source").length === 0) loaded.add(urls[urls.length - 1]!);
    } else if (!inPicture && urls[0]?.startsWith("/")) loaded.add(urls[0]);
  });
  for (const u of loaded)
    if (u.startsWith("/") && !u.endsWith("/"))
      weight += statSync(join(DIST, decodeURIComponent(u))).size;
  if (weight > PAGE_BUDGET)
    problems.push(
      `${page}: ${Math.round(weight / 1024)} KB, over the ${PAGE_BUDGET / 1024} KB budget`,
    );
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href")!;
    if (href.startsWith("/") && !href.startsWith("//") && !resolves(href))
      problems.push(`${page}: link to ${href} goes nowhere`);
  });
}

console.log(`${pages} pages checked`);
for (const p of [...new Set(problems)]) console.log(`problem: ${p}`);
process.exit(problems.length ? 1 : 0);

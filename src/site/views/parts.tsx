/** @jsxImportSource hono/jsx */
import type { StringKey } from "../../shared/strings.ts";
import type { Link, Page, PeopleEntry, Provenance as Prov } from "../../shared/types.ts";
import { DONATE_BUTTON, withLocale, type Route } from "../model.ts";
import type { Ctx } from "./types.ts";

const bare = (semver: string) => semver.replace(/^v/, "");
export const recordUrl = (ctx: Ctx, type: string, id: string, semver = ctx.version?.semver) =>
  semver
    ? `${ctx.underlayWeb}/${ctx.collection}/v/${bare(semver)}/records/${encodeURIComponent(type)}/${encodeURIComponent(id)}`
    : null;
export const versionUrl = (ctx: Ctx, semver = ctx.version?.semver) =>
  semver ? `${ctx.underlayWeb}/${ctx.collection}/v/${bare(semver)}` : null;

/** A string in the page's language, with lang set when it fell back to English. */
export function T(p: { ctx: Ctx; locale: string; k: StringKey }) {
  const lang = p.ctx.site.tLang(p.locale, p.k);
  const text = p.ctx.site.t(p.locale, p.k);
  return lang ? <span lang={lang}>{text}</span> : <>{text}</>;
}

export function Html(p: { html: string }) {
  return <>{p.html ? <div class="md" dangerouslySetInnerHTML={{ __html: p.html }} /> : null}</>;
}

export function Picture(p: {
  ctx: Ctx;
  asset: string | undefined;
  width: number;
  locale: string;
  alt?: string;
  class?: string;
  eager?: boolean;
}) {
  const pic = p.ctx.site.picture(p.asset, p.width, p.locale, p.alt);
  if (!pic) return null;
  const img = (
    <img
      src={pic.src}
      alt={pic.alt}
      lang={pic.altLang}
      width={pic.width}
      height={pic.height}
      class={p.class}
      loading={p.eager ? "eager" : "lazy"}
      decoding="async"
    />
  );
  if (!pic.sources.length) return img;
  return (
    <picture>
      {pic.sources.map((s) => (
        <source type={s.type} srcset={s.srcset} sizes={`${p.width}px`} />
      ))}
      {img}
    </picture>
  );
}

export function Breadcrumb(p: { ctx: Ctx; locale: string; crumbs: Link[]; current: string }) {
  if (!p.crumbs.length) return null;
  return (
    <nav aria-label={p.ctx.site.t(p.locale, "breadcrumbLabel")} class="breadcrumb">
      {p.crumbs.map((c) => (
        <>
          <a href={p.ctx.site.href(c.href)}>{c.label}</a>
          <span class="breadcrumb__sep" aria-hidden="true">
            /
          </span>
        </>
      ))}
      <span aria-current="page">{p.current}</span>
    </nav>
  );
}

/**
 * Who edited the page and when, what AI and human involvement it declares, and the record
 * and collection version it's built from, with its history (standards.md §Provenance).
 */
export function Provenance(p: {
  ctx: Ctx;
  locale: string;
  type: string;
  id: string;
  prov: Prov;
  path: string;
}) {
  const { ctx, locale } = p;
  const { site } = ctx;
  // A page is its record and its sections: the line names whoever changed any of them
  // last, and the page counts as pushed only when all of them are.
  const parts = [{ type: p.type, id: p.id, prov: p.prov }];
  if (p.type === "Page") {
    const page = site.get("Page", p.id);
    if (page)
      for (const { id, section } of site.sections(page))
        parts.push({ type: "Section", id, prov: section.provenance });
  }
  const latest = parts.reduce((a, b) =>
    (b.prov.updated ?? "") > (a.prov.updated ?? "") ? b : a,
  ).prov;
  const prov = {
    ...p.prov,
    editedBy: latest.editedBy,
    editedByName: latest.editedByName,
    updated: latest.updated,
  };
  const editor = prov.editedBy
    ? (site.get("Person", prov.editedBy)?.name ?? prov.editedByName)
    : prov.editedByName;
  // A record published here but not pushed yet isn't in any Underlay version: say so,
  // rather than link to a version that doesn't contain it.
  const pushed = ctx.version !== null && parts.every((x) => site.pushed(x.type, x.id));
  const record = pushed ? recordUrl(ctx, p.type, p.id) : null;
  const version = pushed ? versionUrl(ctx) : null;
  const hash = site.hash(p.type, p.id);
  const subject = `Problem with ${p.path} (${ctx.collection} ${ctx.version?.semver ?? "draft"}, ${p.type} ${p.id})`;
  return (
    <footer class="page-provenance">
      <p>
        {editor && (
          <>
            <T ctx={ctx} locale={locale} k="editedBy" /> {editor}
            <span class="sep" aria-hidden="true">
              ·
            </span>
          </>
        )}
        {prov.updated && (
          <>
            <T ctx={ctx} locale={locale} k="lastUpdated" />{" "}
            <time datetime={prov.updated}>{site.formatDate(prov.updated, locale)}</time>
            <span class="sep" aria-hidden="true">
              ·
            </span>
          </>
        )}
        <a href={`${p.path}history/`}>
          <T ctx={ctx} locale={locale} k="history" />
        </a>
      </p>
      <p>
        <T ctx={ctx} locale={locale} k="source" />:{" "}
        {version ? (
          <a href={version}>
            {ctx.collection} {ctx.version!.semver}
          </a>
        ) : ctx.version ? (
          <span>
            {ctx.collection} (<T ctx={ctx} locale={locale} k="notYetInUnderlay" />)
          </span>
        ) : (
          <span>{ctx.collection} (draft)</span>
        )}
        <span class="sep" aria-hidden="true">
          ·
        </span>
        <T ctx={ctx} locale={locale} k="sourceRecord" />{" "}
        {record ? (
          <a href={record}>
            <code>
              {p.type}/{p.id}
            </code>
          </a>
        ) : (
          <code>
            {p.type}/{p.id}
          </code>
        )}
        {hash && (
          <>
            <span class="sep" aria-hidden="true">
              ·
            </span>
            <code title={`SHA-256 ${hash}`}>{hash.slice(0, 12)}</code>
          </>
        )}
      </p>
      {p.prov.collaboration?.length ? (
        <p class="tags">
          {p.prov.collaboration.map((c) => (
            <span class={`tag tag--${c.by}`}>
              {site.t(locale, c.by === "ai" ? "aiTag" : "humanTag")} ·{" "}
              {c.task.charAt(0).toUpperCase() + c.task.slice(1)}
            </span>
          ))}
        </p>
      ) : null}
      {/* The address is shown too: a mailto link does nothing where no mail app is set up. */}
      <p>
        <a href={`mailto:info@dotpublic.org?subject=${encodeURIComponent(subject)}`}>
          <T ctx={ctx} locale={locale} k="reportProblem" />
        </a>
        <span class="sep">·</span>
        info@dotpublic.org
      </p>
    </footer>
  );
}

/** On a translation of an earlier English page, so readers know it may not say what the English now says. */
export function TranslationNotice(p: {
  ctx: Ctx;
  route: Route;
  status: "current" | "outdated" | undefined;
}) {
  if (p.status !== "outdated") return null;
  const english = p.ctx.site.routes.find(
    (r) => r.group === p.route.group && r.locale === "en" && r.kind === p.route.kind,
  );
  return (
    <div class="translation-notice" role="note">
      <p>
        <T ctx={p.ctx} locale={p.route.locale} k="outdatedTranslation" />{" "}
        {english && (
          <a href={english.path} hreflang="en" lang="en">
            {p.ctx.site.t(p.route.locale, "readCurrentEnglish")}
          </a>
        )}
      </p>
    </div>
  );
}

export function NewsCards(p: {
  ctx: Ctx;
  locale: string;
  exclude?: string;
  category?: string;
  heading?: boolean;
}) {
  const { site } = p.ctx;
  const labels = Object.fromEntries(
    (site.settings(p.locale).newsCategories ?? []).map((c) => [c.slug, c.label]),
  );
  const items = site
    .news(p.locale, p.category)
    .filter((n) => n.path !== p.exclude)
    .slice(0, 3);
  const all = site.href(withLocale(p.locale, "/news/"));
  return (
    <div class="sidebar-news">
      {p.heading !== false && (
        <h2 class="sidebar-card__heading">
          <a href={all}>{site.t(p.locale, "latestUpdates")}</a>
        </h2>
      )}
      {items.map((n) => (
        <div class="sidebar-card">
          <h3 class="sidebar-card__heading">
            <a href={n.path}>{n.item.title}</a>
          </h3>
          {n.item.summary && <p class="sidebar-card__body">{n.item.summary}</p>}
          <p class="sidebar-card__meta">
            <b>{labels[n.item.category] ?? n.item.category}</b>
            {n.item.date && (
              <>
                {" | "}
                <time datetime={n.item.date}>{site.formatDate(n.item.date, p.locale)}</time>
              </>
            )}
          </p>
        </div>
      ))}
      <a href={all} class="see-all">
        {site.t(p.locale, "seeAllUpdates")} &gt;
      </a>
    </div>
  );
}

/** The section-page sidebar: donate, the About card, the latest news. */
export function Sidebar(p: { ctx: Ctx; locale: string; flags: Page["sidebar"] }) {
  const { site } = p.ctx;
  const settings = site.settings(p.locale);
  const flags = p.flags ?? {};
  return (
    <aside class="sidebar" aria-label={site.t(p.locale, "relatedContentLabel")}>
      {flags.donate && settings.donate && (
        <p class="donate">
          <a href={site.href(settings.donate.href)} rel="noopener">
            <img src={DONATE_BUTTON} width={240} height={39} alt={settings.donate.label} />
          </a>
        </p>
      )}
      {flags.about && settings.about && (
        <div class="info-box">
          <h2>{settings.about.heading}</h2>
          <Html html={site.markdown(settings.about.body)} />
          {settings.about.href && (
            <a href={site.href(settings.about.href)}>{settings.about.linkLabel}</a>
          )}
        </div>
      )}
      {flags.latestNews && <NewsCards ctx={p.ctx} locale={p.locale} />}
    </aside>
  );
}

/** A section's people: cards on the People page, a list of names and roles elsewhere. One Person record each. */
export function PeopleList(p: {
  ctx: Ctx;
  locale: string;
  display: "cards" | "list";
  entries: PeopleEntry[];
}) {
  const { site } = p.ctx;
  const people = p.entries.flatMap((e) => {
    const person = site.get("Person", e.person);
    return person
      ? [
          {
            id: e.person,
            person,
            name: e.name ?? person.name,
            role: e.role ?? site.localized(person.role, p.locale),
          },
        ]
      : [];
  });
  if (p.display === "list") {
    const page = site.href(withLocale(p.locale, "/people/"));
    return (
      <ul>
        {people.map((x) => (
          <li>
            <a href={`${page}#${x.id}`}>{x.name}</a>
            {x.role && ` – ${x.role}`}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div class="people">
      {people.map((x) => (
        <article class="person" id={x.id}>
          <Picture
            ctx={p.ctx}
            asset={x.person.photo}
            width={240}
            locale={p.locale}
            alt={x.person.name}
            class="person__photo"
          />
          <div>
            <h3 class="person__name">
              {x.name} {x.role && <span class="person__role">– {x.role}</span>}
            </h3>
            <Html html={site.markdown(site.localized(x.person.bio, p.locale))} />
          </div>
        </article>
      ))}
    </div>
  );
}

/** A page's sections in order; each heading takes its anchor from the section's id. */
export function Sections(p: { ctx: Ctx; locale: string; page: Page }) {
  const { site } = p.ctx;
  return (
    <>
      {site.sections(p.page).map(({ id, section: s }) => {
        const anchor = s.anchor ?? id.slice(id.indexOf(".") + 1, id.lastIndexOf("@"));
        return (
          <section class="section" aria-labelledby={s.heading ? anchor : undefined}>
            {s.heading &&
              (s.level === 2 ? <h2 id={anchor}>{s.heading}</h2> : <h1 id={anchor}>{s.heading}</h1>)}
            <Html html={site.markdown(s.body)} />
            {s.people && (
              <PeopleList
                ctx={p.ctx}
                locale={p.locale}
                display={s.people.display}
                entries={s.people.entries}
              />
            )}
            <Html html={site.markdown(s.bodyAfter)} />
          </section>
        );
      })}
    </>
  );
}

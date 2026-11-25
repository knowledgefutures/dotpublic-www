/** @jsxImportSource hono/jsx */
import type { HistoryEntry } from "../history.ts";
import { withLocale, type Route } from "../model.ts";
import {
  Breadcrumb,
  Html,
  NewsCards,
  Picture,
  Provenance,
  Sections,
  Sidebar,
  T,
  TranslationNotice,
  recordUrl,
  versionUrl,
} from "./parts.tsx";
import type { Ctx } from "./types.ts";

type R<K extends Route["kind"]> = Extract<Route, { kind: K }>;

export function PageView(p: { ctx: Ctx; route: R<"page"> }) {
  const { ctx, route } = p;
  const { page, locale, path } = route;
  if (page.route === "/news/") return <Listing ctx={ctx} route={route} />;
  const body = (
    <>
      <TranslationNotice ctx={ctx} route={route} status={page.translationStatus} />
      <Sections ctx={ctx} locale={locale} page={page} />
      <Provenance
        ctx={ctx}
        locale={locale}
        type="Page"
        id={route.id}
        prov={page.provenance}
        path={path}
      />
    </>
  );
  return (
    <>
      <Breadcrumb ctx={ctx} locale={locale} crumbs={page.breadcrumb ?? []} current={page.title} />
      {page.layout === "sidebar" ? (
        <div class="with-sidebar">
          <div class="content">{body}</div>
          <Sidebar ctx={ctx} locale={locale} flags={page.sidebar} />
        </div>
      ) : (
        <div class={`content${page.layout === "wide" ? " content--wide" : ""}`}>{body}</div>
      )}
    </>
  );
}

/** One of the nine standards. The instruments and organisations are records shared by every standard that cites them. */
export function StandardView(p: { ctx: Ctx; route: R<"standard"> }) {
  const { ctx, route } = p;
  const { standard: s, locale, path } = route;
  const { site } = ctx;
  const index = withLocale(locale, "/standards/");
  const heading = site.t(locale, "standardsHeading");
  const instrumentsOf = (ids: string[] = []) =>
    ids.flatMap((id) => site.get("Instrument", id) ?? []);
  const orgsOf = (entries: NonNullable<typeof s.organisations> = []) =>
    entries.flatMap((o) => {
      const org = site.get("Organization", o.organization);
      return org ? [{ ...o, org }] : [];
    });
  const instruments = instrumentsOf(s.instruments);
  const instrumentGroups = (s.instrumentGroups ?? [])
    .map((g) => ({ heading: g.heading, items: instrumentsOf(g.instruments) }))
    .filter((g) => g.items.length);
  const orgs = orgsOf(s.organisations);
  const orgGroups = (s.organisationGroups ?? [])
    .map((g) => ({ heading: g.heading, items: orgsOf(g.organisations) }))
    .filter((g) => g.items.length);
  const InstrumentList = (q: { items: typeof instruments }) => (
    <ul class="cites">
      {q.items.map((i) => (
        <li lang="en">
          <span class="muted">{i.issuer} |</span>{" "}
          {i.url ? (
            <a href={site.href(i.url)} rel="noopener">
              {i.title}
            </a>
          ) : (
            i.title
          )}
          {i.note && ` (${i.note})`}
        </li>
      ))}
    </ul>
  );
  const OrgList = (q: { items: typeof orgs }) => (
    <ul class="cites">
      {q.items.map((o) => (
        <li lang="en">
          {o.label ? (
            <span dangerouslySetInnerHTML={{ __html: site.markdown(o.label, true) }} />
          ) : o.org.url ? (
            <a href={site.href(o.org.url)} rel="noopener">
              {o.org.name}
            </a>
          ) : (
            o.org.name
          )}
          {(o.descriptor ?? o.org.descriptor) && (
            <span class="muted"> | {o.descriptor ?? o.org.descriptor}</span>
          )}
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <Breadcrumb
        ctx={ctx}
        locale={locale}
        crumbs={[{ label: heading, href: index }]}
        current={s.name}
      />
      <div class="with-sidebar">
        <article class="content">
          <TranslationNotice ctx={ctx} route={route} status={s.translationStatus} />
          <h1>{s.name}</h1>
          <p class="summary">{s.summary}</p>
          <Html html={site.markdown(s.body)} />
          {s.requirements?.length ? (
            <section aria-labelledby="requirements">
              <h2 id="requirements">{s.requirementsHeading}</h2>
              {s.requirementsIntro ? (
                // The earlier layout: an introduction, then the requirements as a list.
                <>
                  <Html html={site.markdown(s.requirementsIntro)} />
                  <ul>
                    {s.requirements.map((r) => (
                      <li dangerouslySetInnerHTML={{ __html: site.markdown(r, true) }} />
                    ))}
                  </ul>
                </>
              ) : (
                s.requirements.map((r) => <Html html={site.markdown(r)} />)
              )}
            </section>
          ) : null}
          {instruments.length || instrumentGroups.length ? (
            <section aria-labelledby="instruments">
              <h2 id="instruments">{s.instrumentsHeading}</h2>
              {instruments.length ? <InstrumentList items={instruments} /> : null}
              {instrumentGroups.map((g) => (
                <>
                  <h3>{g.heading}</h3>
                  <InstrumentList items={g.items} />
                </>
              ))}
            </section>
          ) : null}
          {orgs.length || orgGroups.length ? (
            <section aria-labelledby="organisations">
              <h2 id="organisations">{s.organisationsHeading}</h2>
              {orgs.length ? <OrgList items={orgs} /> : null}
              {orgGroups.map((g) => (
                <>
                  <h3>{g.heading}</h3>
                  <OrgList items={g.items} />
                </>
              ))}
            </section>
          ) : null}
          {s.related?.length ? (
            <p class="related">
              <b>
                <T ctx={ctx} locale={locale} k="relatedStandards" />:
              </b>{" "}
              {s.related.map((r, i) => (
                <>
                  {i > 0 && <span aria-hidden="true"> | </span>}
                  <a href={site.href(r.href)}>{r.label}</a>
                </>
              ))}
            </p>
          ) : null}
          <Provenance
            ctx={ctx}
            locale={locale}
            type="Standard"
            id={route.id}
            prov={s.provenance}
            path={path}
          />
        </article>
        <aside class="sidebar sidebar--detail" aria-label={site.t(locale, "relatedContentLabel")}>
          <nav class="subnav" aria-label={heading}>
            <a href={index} class="subnav__heading">
              {heading}
            </a>
            <ul>
              {site.standards(locale).map((r) => (
                <li>
                  <a href={r.path} aria-current={r.path === path ? "page" : undefined}>
                    {r.standard.name}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <NewsCards ctx={ctx} locale={locale} />
        </aside>
      </div>
    </>
  );
}

export function NewsView(p: { ctx: Ctx; route: R<"news"> }) {
  const { ctx, route } = p;
  const { item: n, locale, path } = route;
  const { site } = ctx;
  const labels = Object.fromEntries(
    (site.settings(locale).newsCategories ?? []).map((c) => [c.slug, c.label]),
  );
  const person = site.get("Person", n.author?.person);
  const authorName = n.author?.name ?? person?.name;
  const authorBio = n.author?.bio ?? site.localized(person?.role, locale);
  return (
    <div class="with-sidebar">
      <article class="content">
        <nav aria-label={site.t(locale, "articleTagsLabel")} class="breadcrumb">
          <a href={withLocale(locale, "/news/")}>{site.t(locale, "allStories")}</a>
          <span class="breadcrumb__sep" aria-hidden="true">
            /
          </span>
          <a href={withLocale(locale, `/news/${n.category}/`)}>
            {labels[n.category] ?? n.category}
          </a>
        </nav>
        <TranslationNotice ctx={ctx} route={route} status={n.translationStatus} />
        {n.hero && (
          <div class="hero">
            <Picture ctx={ctx} asset={n.hero} width={740} locale={locale} eager />
          </div>
        )}
        <h1>{n.title}</h1>
        {n.date && (
          <p class="meta">
            <time datetime={n.date}>{site.formatDate(n.date, locale)}</time>
          </p>
        )}
        {n.standfirst && <p class="standfirst">{n.standfirst}</p>}
        {authorName && (
          <div class="author">
            <Picture
              ctx={ctx}
              asset={n.author?.photo ?? person?.photo}
              width={72}
              locale={locale}
              alt={authorName}
              class="author__photo"
            />
            <div>
              <b>{authorName}</b>
              {authorBio && <span class="muted">{authorBio}</span>}
            </div>
          </div>
        )}
        <Html html={site.markdown(n.body)} />
        {n.boilerplate && (
          <div class="boilerplate">
            <Html html={site.markdown(n.boilerplate)} />
          </div>
        )}
        <Provenance
          ctx={ctx}
          locale={locale}
          type="NewsItem"
          id={route.id}
          prov={n.provenance}
          path={path}
        />
      </article>
      <aside class="sidebar" aria-label={site.t(locale, "relatedContentLabel")}>
        <NewsCards ctx={ctx} locale={locale} exclude={path} category={n.category} heading={false} />
      </aside>
    </div>
  );
}

/** The news index and its category listings: a grid, with a list view a button away when JavaScript runs. */
export function Listing(p: { ctx: Ctx; route: R<"page"> | R<"category"> }) {
  const { ctx, route } = p;
  const { site } = ctx;
  const { page, locale } = route;
  const category = route.kind === "category" ? route.category : undefined;
  const settings = site.settings(locale);
  const labels = Object.fromEntries((settings.newsCategories ?? []).map((c) => [c.slug, c.label]));
  const items = site.news(locale, category);
  const categories = (settings.newsCategories ?? []).filter(
    (c) => site.news(locale, c.slug).length,
  );
  const meta = (n: (typeof items)[number]) => (
    <p class="meta">
      <b>{labels[n.item.category] ?? n.item.category}</b>
      {n.item.date && (
        <>
          {" | "}
          <time datetime={n.item.date}>{site.formatDate(n.item.date, locale)}</time>
        </>
      )}
    </p>
  );
  return (
    <div class="content content--wide">
      <div class="news-header">
        <h1>{category ? (labels[category] ?? category) : page.title}</h1>
        <a
          href={withLocale(locale, "/news/feed.xml")}
          class="rss"
          aria-label={site.t(locale, "rssFeedLabel")}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="6.18" cy="17.82" r="2.18" fill="currentColor" />
            <path
              d="M4 4.44v2.83c7.03 0 12.73 5.7 12.73 12.73h2.83c0-8.59-6.97-15.56-15.56-15.56zm0 5.66v2.83c3.9 0 7.07 3.17 7.07 7.07h2.83c0-5.47-4.43-9.9-9.9-9.9z"
              fill="currentColor"
            />
          </svg>
          {site.t(locale, "rssFeed")}
        </a>
      </div>
      <div class="news-filters">
        <nav class="pills" aria-label={site.t(locale, "newsFilterLabel")}>
          <a
            href={withLocale(locale, "/news/")}
            class={`pill${category ? "" : " pill--active"}`}
            aria-current={category ? undefined : "page"}
          >
            {site.t(locale, "newsAll")}
          </a>
          {categories.map((c) => (
            <a
              href={withLocale(locale, `/news/${c.slug}/`)}
              class={`pill${category === c.slug ? " pill--active" : ""}`}
              aria-current={category === c.slug ? "page" : undefined}
            >
              {c.label}
            </a>
          ))}
        </nav>
        <div class="view-toggle" role="group" aria-label={site.t(locale, "viewToggleLabel")}>
          <button
            type="button"
            data-view="grid"
            aria-pressed="true"
            aria-label={site.t(locale, "gridView")}
          >
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" width="20" height="20">
              <rect width="28" height="28" rx="5" />
              <rect x="36" width="28" height="28" rx="5" />
              <rect y="36" width="28" height="28" rx="5" />
              <rect x="36" y="36" width="28" height="28" rx="5" />
            </svg>
          </button>
          <button
            type="button"
            data-view="list"
            aria-pressed="false"
            aria-label={site.t(locale, "listView")}
          >
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false" width="20" height="20">
              <rect width="64" height="12" rx="6" />
              <rect y="26" width="64" height="12" rx="6" />
              <rect y="52" width="64" height="12" rx="6" />
            </svg>
          </button>
        </div>
      </div>
      <div class="news" data-view="grid">
        {items.map((n) => (
          <article class="news-item">
            {meta(n)}
            <h2>
              <a href={n.path}>{n.item.title}</a>
            </h2>
            {n.item.summary && <p>{n.item.summary}</p>}
          </article>
        ))}
      </div>
      <Provenance
        ctx={ctx}
        locale={locale}
        type="Page"
        id={route.id}
        prov={page.provenance}
        path={withLocale(locale, "/news/")}
      />
    </div>
  );
}

/** Every change to a page's content, and why (standards.md §Provenance). */
export function HistoryView(p: { ctx: Ctx; route: R<"history">; entries: HistoryEntry[] }) {
  const { ctx, route, entries } = p;
  const { site } = ctx;
  const { locale } = route;
  const L = (k: Parameters<typeof site.t>[1]) => <T ctx={ctx} locale={locale} k={k} />;
  const label = {
    added: L("historyAdded"),
    updated: L("historyUpdated"),
    removed: L("historyRemoved"),
  };
  // Published here and not yet in Underlay: the page, or one of its sections.
  const page = route.type === "Page" ? site.get("Page", route.id) : undefined;
  const pending =
    !site.pushed(route.type, route.id) ||
    (page ? site.sections(page).some(({ id }) => !site.pushed("Section", id)) : false);
  return (
    <div class="content">
      <Breadcrumb
        ctx={ctx}
        locale={locale}
        crumbs={[{ label: route.title, href: route.of }]}
        current={site.t(locale, "history")}
      />
      <h1>
        {L("historyOf")} {route.title}
      </h1>
      <p class="muted">{L("historyIntro")}</p>
      {pending && <p>{L(entries.length ? "historyPending" : "historyNotYet")}</p>}
      <ol class="history" reversed>
        {entries.map((e) => {
          const vurl = versionUrl(ctx, e.semver);
          const by = [...new Set(e.notes.flatMap((n) => (n.by ? [n.by] : [])))];
          return (
            <li>
              <h2>
                <time datetime={e.createdAt}>{site.formatDate(e.createdAt, locale)}</time>
              </h2>
              <p class="meta">
                {by.length > 0 && (
                  <>
                    {L("publishedBy")} {by.join(", ")} ·{" "}
                  </>
                )}
                {L("inUnderlay")}:{" "}
                {vurl ? (
                  <a href={vurl}>
                    {ctx.collection} {e.semver}
                  </a>
                ) : (
                  `${ctx.collection} ${e.semver}`
                )}
              </p>
              {e.notes.map((n) => (
                <p>
                  {L("changeNote")}: <span lang="en">{n.note}</span>
                </p>
              ))}
              {e.parts.map((part) => {
                const url = recordUrl(ctx, part.type, part.id, e.semver);
                return (
                  <div class="history__part">
                    <p>
                      <b>
                        {label[part.change]}:{" "}
                        {part.type === "Section" ? <>“{part.label}”</> : route.title}
                      </b>{" "}
                      ·{" "}
                      {url ? (
                        <a href={url}>
                          <code>
                            {part.type}/{part.id}
                          </code>
                        </a>
                      ) : (
                        <code>
                          {part.type}/{part.id}
                        </code>
                      )}
                      {part.hash && <code title={part.hash}> {part.hash.slice(0, 12)}</code>}
                    </p>
                    {part.changeNote && (
                      <p>
                        {L("changeNote")}: {part.changeNote}
                      </p>
                    )}
                    {part.diff && (
                      <div class="diff">
                        {part.diff.map((d) =>
                          d.added ? (
                            <ins>{d.value}</ins>
                          ) : d.removed ? (
                            <del>{d.value}</del>
                          ) : (
                            d.value
                          ),
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </li>
          );
        })}
      </ol>
      <p>
        <a href={route.of}>{L("backToPage")}</a>
      </p>
    </div>
  );
}

export function NotFound(p: { ctx: Ctx; locale: string }) {
  const { site } = p.ctx;
  return (
    <div class="content">
      <h1>{site.t(p.locale, "notFoundTitle")}</h1>
      <p>{site.t(p.locale, "notFoundBody")}</p>
      <p>
        <a href={withLocale(p.locale, "/")}>{site.t(p.locale, "goHome")}</a>
      </p>
    </div>
  );
}

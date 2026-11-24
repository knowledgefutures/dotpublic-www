/** @jsxImportSource hono/jsx */
import type { Child } from "hono/jsx";
import { DEFAULT_LOCALE, withLocale, type Route } from "../model.ts";
import { Picture } from "./parts.tsx";
import type { Ctx } from "./types.ts";

export function Layout(p: {
  ctx: Ctx;
  route: Route | undefined;
  locale: string;
  path: string;
  title: string;
  description?: string | undefined;
  jsonLd?: Record<string, unknown> | undefined;
  noindex?: boolean;
  children: Child;
}) {
  const { site, assets, canonical } = p.ctx;
  const settings = site.settings(p.locale);
  const dir = site.languages().find((l) => l.locale === p.locale)?.dir ?? "ltr";
  const fullTitle =
    p.path === "/" || p.title === settings.siteName
      ? settings.siteName
      : `${p.title} – ${settings.siteName}`;
  const alts = p.route ? site.alternates(p.route).filter((a) => a.exists) : [];
  const en = alts.find((a) => a.locale === DEFAULT_LOCALE);
  const feed = withLocale(p.locale, "/news/feed.xml");
  return (
    <html lang={p.locale} dir={dir}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{fullTitle}</title>
        {p.description && <meta name="description" content={p.description} />}
        {p.noindex && <meta name="robots" content="noindex" />}
        <link rel="canonical" href={canonical + p.path} />
        {alts.map((a) => (
          <link rel="alternate" hreflang={a.locale} href={canonical + a.path} />
        ))}
        {en && <link rel="alternate" hreflang="x-default" href={canonical + en.path} />}
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link
          rel="alternate"
          type="application/rss+xml"
          title={`${settings.siteName} — RSS`}
          href={feed}
        />
        <link
          rel="preload"
          href="/fonts/Atkinson-Hyperlegible-Regular-102a.woff2"
          as="font"
          type="font/woff2"
          crossorigin=""
        />
        <link
          rel="preload"
          href="/fonts/Inter-latin.woff2"
          as="font"
          type="font/woff2"
          crossorigin=""
        />
        <link rel="stylesheet" href={assets.css} />
        <meta property="og:title" content={p.title} />
        <meta property="og:site_name" content={settings.siteName} />
        <meta property="og:url" content={canonical + p.path} />
        <meta property="og:locale" content={p.locale} />
        {p.description && <meta property="og:description" content={p.description} />}
        <meta property="og:image" content={`${canonical}/img/logo.png`} />
        {/* A data block, not a script: "</" is escaped so the text can't close the element. */}
        {p.jsonLd && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(p.jsonLd).replace(/</g, "\\u003c") }}
          />
        )}
        <script type="module" src={assets.js} />
      </head>
      <body>
        <Header ctx={p.ctx} route={p.route} locale={p.locale} path={p.path} />
        <div class="container">
          <main id="main" tabindex={-1}>
            {p.children}
          </main>
        </div>
        <Footer ctx={p.ctx} locale={p.locale} />
      </body>
    </html>
  );
}

function Header(p: { ctx: Ctx; route: Route | undefined; locale: string; path: string }) {
  const { site } = p.ctx;
  const settings = site.settings(p.locale);
  const home = withLocale(p.locale, "/");
  const nav = settings.nav.map((l) => {
    const href = site.href(l.href);
    return { ...l, href, active: p.path.startsWith(href) };
  });
  const items = nav.map((l) => (
    <li>
      <a
        href={l.href}
        class={l.active ? "active" : undefined}
        aria-current={l.active ? "page" : undefined}
      >
        {l.label}
      </a>
    </li>
  ));
  const t = (k: Parameters<typeof site.t>[1]) => site.t(p.locale, k);
  return (
    <>
      <a class="skip-link" href="#main" lang={site.tLang(p.locale, "skipToContent")}>
        {t("skipToContent")}
      </a>
      {/* Opens as a #target without JavaScript; site.ts adds focus handling and Escape. */}
      <div
        class="nav-overlay"
        id="navOverlay"
        role="dialog"
        aria-modal="true"
        aria-label={t("mainNavLabel")}
      >
        <div class="nav-overlay-header">
          <a href={home} class="logo" aria-label={t("homeLabel")}>
            <img src="/img/logo.svg" alt={settings.siteName} width={120} height={40} />
          </a>
          <a
            class="nav-close"
            id="navClose"
            href="#"
            role="button"
            aria-label={t("closeNavigation")}
          >
            <img src="/img/close-nav.svg" alt="" width={40} height={40} />
          </a>
        </div>
        <ul>{items}</ul>
        <div class="nav-overlay-lang">
          <LanguageMenu ctx={p.ctx} route={p.route} locale={p.locale} />
        </div>
      </div>
      <header>
        <div class="header-container">
          <a href={home} class="logo" aria-label={t("homeLabel")}>
            <img src="/img/logo.svg" alt={settings.siteName} width={180} height={60} />
          </a>
          <nav class="nav-desktop" aria-label={t("mainNavLabel")}>
            <ul>{items}</ul>
          </nav>
          <LanguageMenu ctx={p.ctx} route={p.route} locale={p.locale} />
          <a
            class="nav-toggle"
            id="navToggle"
            href="#navOverlay"
            role="button"
            aria-label={t("openNavigation")}
            aria-expanded="false"
            aria-controls="navOverlay"
          >
            <img src="/img/open-nav.svg" alt="" width={32} height={32} />
          </a>
        </div>
      </header>
    </>
  );
}

/**
 * Every language, each named in its own language: a details/summary disclosure over a
 * list of links, so it opens without JavaScript and takes more languages as they come.
 */
function LanguageMenu(p: { ctx: Ctx; route: Route | undefined; locale: string }) {
  const { site } = p.ctx;
  const current = site.languages().find((l) => l.locale === p.locale);
  const items = p.route
    ? site.alternates(p.route)
    : site.languages().map((l) => ({ ...l, path: withLocale(l.locale, "/"), exists: true }));
  return (
    <details class="lang-menu">
      <summary aria-label={`${site.t(p.locale, "language")}: ${current?.label ?? p.locale}`}>
        <svg
          class="lang-menu__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
          <path d="M2 12h20" />
        </svg>
        <span class="lang-menu__label">{current?.label ?? p.locale}</span>
        <svg
          class="lang-menu__chevron"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </summary>
      <ul class="lang-menu__list" aria-label={site.t(p.locale, "languageMenuLabel")}>
        {items.map((l) => (
          <li>
            <a
              href={l.path}
              lang={l.locale}
              hreflang={l.locale}
              aria-current={l.locale === p.locale ? "true" : undefined}
            >
              <span>{l.label}</span>
              {!l.exists && l.locale !== p.locale && (
                <span class="lang-menu__missing" lang={p.locale}>
                  {site.t(p.locale, "notTranslated")}
                </span>
              )}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * How wide a partner's logo shows. Logos of one height look mismatched (a long wordmark
 * dwarfs a square mark), so each gets about the same area instead, within a height and a
 * width: wide ones come out shorter, square ones taller.
 */
const LOGO = { area: 10_800, maxHeight: 66, maxWidth: 200 };
function logoWidth(asset: { width?: number; height?: number } | undefined): number {
  const ratio = asset?.width && asset.height ? asset.width / asset.height : 2.5;
  const height = Math.min(Math.sqrt(LOGO.area / ratio), LOGO.maxHeight);
  return Math.round(Math.min(height * ratio, LOGO.maxWidth));
}

function Footer(p: { ctx: Ctx; locale: string }) {
  const { site } = p.ctx;
  const settings = site.settings(p.locale);
  const partners = (settings.partners ?? []).flatMap((x) => {
    const org = site.get("Organization", x.organization);
    return org ? [{ ...x, org }] : [];
  });
  const about =
    site.routeOf("Page", `about-this-site@${p.locale}`) ??
    site.routeOf("Page", "about-this-site@en");
  // Three parts: the organization (logo, its legal statement) beside the links; the partners
  // between two rules; About this site on its own at the end.
  return (
    <footer>
      <div class="footer-stack">
        <div class="footer-top">
          <div class="footer-brand">
            <a href={withLocale(p.locale, "/")} class="footer-logo">
              <img src="/img/logo.svg" alt={settings.siteName} width={160} height={35} />
            </a>
            <div
              class="legals"
              dangerouslySetInnerHTML={{ __html: site.markdown(settings.legal) }}
            />
          </div>
          <ul class="footer-links-main">
            {settings.footerLinks.map((l) => (
              <li>
                <a href={site.href(l.href)}>{l.label}</a>
              </li>
            ))}
          </ul>
        </div>
        {partners.length > 0 && (
          <section class="footer-partners-section" aria-labelledby="footer-partners-heading">
            <h2
              id="footer-partners-heading"
              class="footer-label"
              lang={site.tLang(p.locale, "partners")}
            >
              {site.t(p.locale, "partners")}
            </h2>
            <ul class="footer-partners">
              {partners.map((x) => (
                <li>
                  <a href={x.org.url && site.href(x.org.url)} rel="noopener">
                    <Picture
                      ctx={p.ctx}
                      asset={x.org.logo}
                      width={logoWidth(site.get("Asset", x.org.logo))}
                      locale={p.locale}
                      alt={x.label ?? x.org.name}
                    />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        {about && (
          <p class="footer-about">
            <a href={about.path} hreflang={about.locale}>
              {about.kind === "page" ? about.page.title : site.t(p.locale, "aboutThisSite")}
            </a>
          </p>
        )}
      </div>
    </footer>
  );
}

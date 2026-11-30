// dotpublic-www: the public site, its admin, and the sync with Underlay, in one Worker.

import { Hono } from "hono";
import { admin, preview } from "./admin.ts";
import { completeLogin, currentUser, signOut, startLogin } from "./auth.ts";
import type { AppEnv, Env } from "./env.ts";
import { db, getPushMode } from "./mirror.ts";
import { push } from "./publish.ts";
import {
  forgetState,
  SECURITY_HEADERS,
  serveFile,
  serveOldPath,
  servePage,
  serveVariant,
} from "./public.ts";
import { sync } from "./sync.ts";
import * as t from "./db/schema.ts";

const app = new Hono<AppEnv>();

/** The bare domain, and hosts the site used to answer on: all send people to APP_URL. */
const FORMER_HOSTS = [
  "dotpublic.org",
  "dotpublic-www.kfutures.org",
  "dotpublic.knowledgefutures.org",
];

app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  if (FORMER_HOSTS.includes(url.hostname))
    return c.redirect(`${c.env.APP_URL}${url.pathname}${url.search}`, 301);
  await next();
});

app.use("*", async (c, next) => {
  c.set("user", null);
  await next();
});
const withUser = async (c: any, next: () => Promise<void>) => {
  c.set("user", await currentUser(c));
  await next();
};

// ── Sign-in ────────────────────────────────────────────────────────────────────

app.get("/auth/login", startLogin);
app.get("/auth/callback", completeLogin);
// A POST from this site's own pages, so another site can't sign an editor out.
app.post("/auth/logout", (c) => {
  const site = c.req.header("sec-fetch-site");
  if (site && site !== "same-origin") return c.text("Sign out from this site.", 403);
  signOut(c);
  return c.redirect("/", 303);
});

// ── Admin ──────────────────────────────────────────────────────────────────────

/**
 * Changes come only from this site's own pages. The session cookie is SameSite=Lax, which
 * other sites on the same registrable domain (any *.dotpublic.org) still
 * get sent with their requests; browsers say where a request came from, so refuse the rest.
 */
app.use("/api/admin/*", async (c, next) => {
  if (c.req.method === "GET" || c.req.method === "HEAD") return next();
  const site = c.req.header("sec-fetch-site");
  const origin = c.req.header("origin");
  if ((site && site !== "same-origin") || (origin && origin !== new URL(c.req.url).origin))
    return c.json({ error: "Changes have to come from this site." }, 403);
  return next();
});
app.use("/api/admin/*", withUser);
app.route("/api/admin", admin);

app.use("/admin", withUser);
app.use("/admin/*", withUser);
app.get("/admin/preview/*", async (c) => {
  const user = c.get("user");
  if (!user || user.role === "none") return c.text("Sign in to preview.", 401);
  return preview(c.env, c.req.path.replace(/^\/admin\/preview/, "") || "/");
});
/** The admin SPA. Signed-out visitors go to KF Auth first; the SPA handles "no access". */
app.get("/admin/*", async (c) => {
  if (!c.get("user"))
    return c.redirect(`/auth/login?returnTo=${encodeURIComponent(c.req.path)}`, 302);
  const res = await c.env.ASSETS.fetch(new Request(new URL("/admin/index.html", c.req.url)));
  return new Response(res.body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      ...SECURITY_HEADERS,
    },
  });
});
app.get("/admin", (c) => c.redirect("/admin/", 301));

// ── Files ──────────────────────────────────────────────────────────────────────

app.get("/files/:hash", serveFile);
app.get("/media/:hash/:variant", serveVariant);
app.get("/img/*", serveOldPath);

// ── Pages ──────────────────────────────────────────────────────────────────────

app.on(["GET", "HEAD"], "*", servePage);

app.onError((err, c) => {
  console.error(err);
  return c.text("Something went wrong on our side.", 500, SECURITY_HEADERS);
});

export default {
  fetch: app.fetch,
  /**
   * Nightly: pull anything pushed to Underlay from elsewhere and, only when an admin has
   * set pushing to daily, push what's been published since the last push.
   */
  async scheduled(_: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        const d = db(env);
        const result = await sync(env, d);
        await d.insert(t.audit).values({ action: "pull (nightly)", detail: result });
        if ((await getPushMode(d)) === "daily") {
          const pushed = await push(env, d, {
            id: null,
            email: "nightly@dotpublic-www",
            name: "Nightly push",
          });
          if (pushed)
            await d
              .insert(t.audit)
              .values({ action: "push (nightly)", detail: { semver: pushed.semver } });
        }
        forgetState();
      })(),
    );
  },
} satisfies ExportedHandler<Env>;

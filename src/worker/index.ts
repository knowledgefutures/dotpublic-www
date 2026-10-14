// dotpublic-www: the public site, its admin, and the sync with Underlay, in one Worker.
// See planning/dotpublic/www/architecture.md in kf-meta.

import { Hono } from "hono";
import { admin, preview } from "./admin.ts";
import { completeLogin, currentUser, signOut, startLogin } from "./auth.ts";
import type { AppEnv, Env } from "./env.ts";
import { db } from "./mirror.ts";
import {
  forgetHead,
  SECURITY_HEADERS,
  serveFile,
  serveOldPath,
  servePage,
  serveVariant,
} from "./public.ts";
import { sync } from "./sync.ts";
import * as t from "./db/schema.ts";

const app = new Hono<AppEnv>();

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
app.get("/auth/logout", (c) => {
  signOut(c);
  return c.redirect("/", 302);
});

// ── Admin ──────────────────────────────────────────────────────────────────────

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
app.get("/img/*", async (c) => (await serveOldPath(c)) ?? c.notFound());

// ── Pages ──────────────────────────────────────────────────────────────────────

app.on(["GET", "HEAD"], "*", servePage);

app.onError((err, c) => {
  console.error(err);
  return c.text("Something went wrong on our side.", 500, SECURITY_HEADERS);
});

export default {
  fetch: app.fetch,
  /** Nightly: bring the mirror up to the Underlay head. */
  async scheduled(_: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        const d = db(env);
        const result = await sync(env, d);
        forgetHead();
        await d.insert(t.audit).values({ action: "sync (nightly)", detail: result });
      })(),
    );
  },
} satisfies ExportedHandler<Env>;

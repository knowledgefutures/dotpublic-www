// KF Auth sign-in (OIDC, discovery-first), ported from jocn/forum's auth.ts. The client is
// `dotpublic_www`, registered in the KF Console (staff → OAuth clients) with this site's
// /auth/callback; its secret is the OIDC_CLIENT_SECRET Worker secret. Security: PKCE S256,
// a 24-byte state, httpOnly secure Lax cookies, the access token used once for userinfo
// and dropped, relative-only return paths.
//
// The cookie says who you are; the users table says what you may do. Being a KF Auth
// admin grants nothing here.

import { eq } from "drizzle-orm";
import { getCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import * as t from "./db/schema.ts";
import type { AppContext, Env, User } from "./env.ts";
import { db } from "./mirror.ts";

const SESSION = "dp_session";
const OAUTH = "dp_oauth";
const SESSION_TTL = 60 * 60 * 24 * 7;
const SESSION_VERSION = 1;

type Oidc = { authorization_endpoint: string; token_endpoint: string; userinfo_endpoint: string };
let discovered: Oidc | null = null;
async function discover(issuer: string): Promise<Oidc> {
  if (discovered) return discovered;
  const res = await fetch(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
  if (!res.ok) throw new Error(`KF Auth discovery failed at ${issuer} (${res.status})`);
  return (discovered = (await res.json()) as Oidc);
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const random = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const challenge = async (v: string) =>
  b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))));
const safeReturn = (raw: string | undefined) =>
  raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/admin/";
const secure = (env: Env) => env.APP_URL.startsWith("https:");
function secret(env: Env) {
  if (!env.SESSION_SECRET)
    throw new Error(
      "SESSION_SECRET is not set (.dev.vars locally, wrangler secret put SESSION_SECRET deployed).",
    );
  return env.SESSION_SECRET;
}
const cookie = (env: Env, maxAge: number) => ({
  httpOnly: true,
  secure: secure(env),
  sameSite: "Lax" as const,
  path: "/",
  maxAge,
});

export async function startLogin(c: AppContext) {
  const cfg = await discover(c.env.OIDC_ISSUER_URL);
  const verifier = random(32);
  const state = random(24);
  await setSignedCookie(
    c,
    OAUTH,
    JSON.stringify({ verifier, state, returnTo: safeReturn(c.req.query("returnTo")) }),
    secret(c.env),
    cookie(c.env, 600),
  );
  const url = new URL(cfg.authorization_endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", c.env.OIDC_CLIENT_ID);
  url.searchParams.set("redirect_uri", `${c.env.APP_URL}/auth/callback`);
  url.searchParams.set("scope", "openid profile email");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", await challenge(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  // An invite link carries the person's address: KF Auth opens on its emailed-code form with
  // it filled in (and creates their account if they don't have one).
  const hint = c.req.query("login_hint")?.trim().toLowerCase();
  if (hint && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(hint)) url.searchParams.set("login_hint", hint);
  return c.redirect(url.toString(), 302);
}

export async function completeLogin(c: AppContext) {
  const raw = await getSignedCookie(c, secret(c.env), OAUTH);
  if (!raw) return c.redirect("/admin/?error=oauth_state_missing", 302);
  const { verifier, state, returnTo } = JSON.parse(raw) as {
    verifier: string;
    state: string;
    returnTo: string;
  };
  const code = c.req.query("code");
  if (c.req.query("state") !== state || !code) return c.redirect("/admin/?error=oauth_state", 302);

  const cfg = await discover(c.env.OIDC_ISSUER_URL);
  const token = await fetch(cfg.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${c.env.APP_URL}/auth/callback`,
      client_id: c.env.OIDC_CLIENT_ID,
      client_secret: c.env.OIDC_CLIENT_SECRET,
      code_verifier: verifier,
    }),
  });
  if (!token.ok) return c.redirect("/admin/?error=oauth_token", 302);
  const { access_token } = (await token.json()) as { access_token: string };
  const info = await fetch(cfg.userinfo_endpoint, {
    headers: { authorization: `Bearer ${access_token}` },
  });
  if (!info.ok) return c.redirect("/admin/?error=oauth_userinfo", 302);
  const claims = (await info.json()) as Record<string, unknown>;
  const email = String(claims.email ?? "").toLowerCase();
  if (!email) return c.redirect("/admin/?error=oauth_no_email", 302);
  const name = String(claims.name ?? "").trim() || email;

  await upsertUser(c.env, { email, name, sub: String(claims.sub ?? "") });
  await setSignedCookie(
    c,
    SESSION,
    JSON.stringify({ v: SESSION_VERSION, email }),
    secret(c.env),
    cookie(c.env, SESSION_TTL),
  );
  return c.redirect(safeReturn(returnTo), 302);
}

/** Record the sign-in; bootstrap admins are promoted, and only ever upward. */
async function upsertUser(env: Env, u: { email: string; name: string; sub: string }) {
  const d = db(env);
  const bootstrap = env.BOOTSTRAP_ADMIN_EMAILS.split(",")
    .map((e) => e.trim().toLowerCase())
    .includes(u.email);
  const now = new Date().toISOString();
  const existing = await d.select().from(t.users).where(eq(t.users.email, u.email)).get();
  if (existing) {
    await d
      .update(t.users)
      .set({
        name: u.name,
        sub: u.sub,
        lastSeenAt: now,
        ...(bootstrap ? { role: "admin" as const } : {}),
      })
      .where(eq(t.users.id, existing.id));
  } else {
    await d.insert(t.users).values({
      id: crypto.randomUUID(),
      email: u.email,
      name: u.name,
      sub: u.sub,
      role: bootstrap ? "admin" : "none",
      lastSeenAt: now,
    });
  }
  await d.insert(t.audit).values({
    userId: (await d.select().from(t.users).where(eq(t.users.email, u.email)).get())?.id ?? null,
    action: "sign-in",
    detail: { email: u.email },
  });
}

export async function currentUser(c: AppContext): Promise<User | null> {
  if (!getCookie(c, SESSION)) return null;
  const raw = await getSignedCookie(c, secret(c.env), SESSION);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { v?: number; email?: string };
    if (s.v !== SESSION_VERSION || !s.email) return null;
    const row = await db(c.env).select().from(t.users).where(eq(t.users.email, s.email)).get();
    return row
      ? { id: row.id, email: row.email, name: row.name, role: row.role, personId: row.personId }
      : null;
  } catch {
    return null;
  }
}

export function signOut(c: AppContext) {
  for (const name of [SESSION, OAUTH]) {
    c.header(
      "Set-Cookie",
      `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(c.env) ? "; Secure" : ""}`,
      { append: true },
    );
  }
}

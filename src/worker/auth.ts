// KF Auth sign-in (OIDC, discovery-first), ported from jocn/forum's auth.ts. The client is
// `dotpublic_www`, registered in the KF Console (staff → OAuth clients) with this site's
// /auth/callback; its secret is the OIDC_CLIENT_SECRET Worker secret. Security: PKCE S256,
// a 24-byte state, httpOnly `__Host-` Lax cookies (this host only), a session that expires
// on the server too, a verified email required, the access token used once for userinfo
// and dropped, same-origin return paths.
//
// The cookie says who you are; the users table says what you may do. Being a KF Auth
// admin grants nothing here.

import { eq } from "drizzle-orm";
import { deleteCookie, getCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import * as t from "./db/schema.ts";
import type { AppContext, Env, User } from "./env.ts";
import { db } from "./mirror.ts";
import { SECURITY_HEADERS } from "./public.ts";

const SESSION = "dp_session";
const OAUTH = "dp_oauth";
const SESSION_TTL = 60 * 60 * 24 * 7;
/** 2: `__Host-` cookies with an expiry inside; version 1 sessions sign in again. */
const SESSION_VERSION = 2;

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
/** A path on this site to go back to after sign-in; anything else goes to the admin. */
const safeReturn = (raw: string | undefined) =>
  raw && /^\/(?![/\\])/.test(raw) && !/[\\\s]/.test(raw) ? raw : "/admin/";
const secure = (env: Env) => env.APP_URL.startsWith("https:");
/** Deployed, cookies are `__Host-`: sent only to this host, never set by another subdomain. */
const prefix = (env: Env) => (secure(env) ? ("host" as const) : undefined);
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
  prefix: prefix(env),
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

/** A sign-in that didn't work, said plainly with a way to try again (not a redirect loop). */
const failed = (c: AppContext, why: string) =>
  c.html(
    `<!doctype html><meta charset="utf-8"><title>Sign-in failed</title><p>${why}</p><p><a href="/auth/login">Try again</a></p>`,
    403,
    SECURITY_HEADERS,
  );

export async function completeLogin(c: AppContext) {
  const raw = await getSignedCookie(c, secret(c.env), OAUTH, prefix(c.env));
  if (!raw) return failed(c, "The sign-in took too long, or started in another browser.");
  const { verifier, state, returnTo } = JSON.parse(raw) as {
    verifier: string;
    state: string;
    returnTo: string;
  };
  const code = c.req.query("code");
  if (c.req.query("state") !== state || !code)
    return failed(c, "This sign-in doesn't match the one this browser started.");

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
  if (!token.ok) return failed(c, "KF Auth didn't accept the sign-in.");
  const { access_token } = (await token.json()) as { access_token: string };
  const info = await fetch(cfg.userinfo_endpoint, {
    headers: { authorization: `Bearer ${access_token}` },
  });
  if (!info.ok) return failed(c, "KF Auth didn't say who you are.");
  const claims = (await info.json()) as Record<string, unknown>;
  const email = String(claims.email ?? "").toLowerCase();
  if (!email) return failed(c, "Your KF Auth account has no email address.");
  // Access goes by email address, so it has to be one KF Auth has seen the person receive
  // mail at (an ORCID sign-in can carry an address ORCID never checked).
  if (claims.email_verified !== true)
    return failed(
      c,
      "Your KF Auth account's email address isn't verified. Sign in with a code sent to your email instead.",
    );
  const name = String(claims.name ?? "").trim() || email;

  await upsertUser(c.env, { email, name, sub: String(claims.sub ?? "") });
  await setSignedCookie(
    c,
    SESSION,
    JSON.stringify({
      v: SESSION_VERSION,
      email,
      exp: Math.floor(Date.now() / 1000) + SESSION_TTL,
    }),
    secret(c.env),
    cookie(c.env, SESSION_TTL),
  );
  // The sign-in is used up: its verifier and state shouldn't outlive it.
  deleteCookie(c, OAUTH, { path: "/", secure: secure(c.env), prefix: prefix(c.env) });
  return c.redirect(safeReturn(returnTo), 302);
}

/** Record the sign-in; bootstrap admins are promoted, and only ever upward. */
async function upsertUser(env: Env, u: { email: string; name: string; sub: string }) {
  const d = db(env);
  const bootstrap = (env.BOOTSTRAP_ADMIN_EMAILS ?? "")
    .split(",")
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
  if (!getCookie(c, SESSION, prefix(c.env))) return null;
  const raw = await getSignedCookie(c, secret(c.env), SESSION, prefix(c.env));
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { v?: number; email?: string; exp?: number };
    if (s.v !== SESSION_VERSION || !s.email || !s.exp || s.exp * 1000 < Date.now()) return null;
    const row = await db(c.env).select().from(t.users).where(eq(t.users.email, s.email)).get();
    return row
      ? { id: row.id, email: row.email, name: row.name, role: row.role, personId: row.personId }
      : null;
  } catch {
    return null;
  }
}

export function signOut(c: AppContext) {
  // The `__Host-` cookies, and the unprefixed ones from before version 2.
  const names = [SESSION, OAUTH].flatMap((n) => (secure(c.env) ? [`__Host-${n}`, n] : [n]));
  for (const name of names) {
    c.header(
      "Set-Cookie",
      `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure(c.env) ? "; Secure" : ""}`,
      { append: true },
    );
  }
}

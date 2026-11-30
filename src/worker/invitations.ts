// Invitations to the admin, sent by KF Auth. This Worker asks, with its own OIDC client
// credentials, for an invitation to an address; KF Auth emails the person a single-use link
// (14 days) that creates their KF account if they have none and brings them back through
// /auth/login, signed in. The Worker never sees the link. The `dotpublic_www` client needs
// "Allow invitations" on in the KF Console. Contract:
// https://console.knowledgefutures.org/docs/signing-in.md#invitations

import { and, desc, eq, sql } from "drizzle-orm";
import * as t from "./db/schema.ts";
import type { Env } from "./env.ts";
import type { Db } from "./mirror.ts";

export type InvitationResult = { sent: true; id: string } | { sent: false; error: string };

const isLocal = (env: Env) => /localhost|127\.0\.0\.1/.test(env.APP_URL);
const headers = (env: Env) => ({
  Authorization: `Basic ${btoa(`${env.OIDC_CLIENT_ID}:${env.OIDC_CLIENT_SECRET}`)}`,
  // knowledgefutures.org's bot check refuses requests without a recognizable agent.
  "User-Agent": `dotPublic www (${env.APP_URL})`,
});

/** KF Auth's answer, as something to show the admin. */
function explain(status: number, error: string | undefined): string {
  if (status === 401) return "KF Auth didn't accept this site's client credentials.";
  if (status === 403 && /not enabled/i.test(error ?? ""))
    return "Invitations aren't turned on for this site in the KF Console yet.";
  if (status === 403) return "KF Auth can't invite this address.";
  if (status === 429) return "Too many invitations right now. Try again later.";
  if (status === 502) return "KF Auth couldn't send the email. Try again.";
  return error ? `KF Auth: ${error}` : `KF Auth answered ${status}.`;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** The email's body. KF Auth puts the link where `{{invitation_url}}` is, and adds a footer. */
function body(name: string, inviter: string, role: string) {
  const greeting = name ? `Hello ${escapeHtml(name)},` : "Hello,";
  const as = role === "admin" ? "an admin" : "an editor";
  return [
    `<p>${greeting}</p>`,
    `<p>${escapeHtml(inviter)} has added you as ${as} of the dotPublic website, www.dotpublic.org.</p>`,
    `<p><a href="{{invitation_url}}">Accept the invitation and sign in</a></p>`,
    `<p>If you don't have a Knowledge Futures account, accepting the invitation creates one. Later, you can sign in at www.dotpublic.org/admin with this email address.</p>`,
  ].join("\n");
}

/** Ask KF Auth to email `email` an invitation to the admin. Logged in the audit table. */
export async function sendInvitation(
  env: Env,
  d: Db,
  opts: {
    inviter: { id: string; name: string; email: string };
    email: string;
    name: string;
    role: string;
  },
): Promise<InvitationResult> {
  const { inviter, email, role } = opts;
  // A name that's only the address prefills nothing useful and reads oddly in a greeting.
  const name = opts.name && opts.name !== email ? opts.name : "";
  const log = (detail: Record<string, unknown>) =>
    d
      .insert(t.audit)
      .values({ userId: inviter.id, action: "user-invite", detail: { email, ...detail } });

  if (isLocal(env)) {
    await log({ sent: false, error: "local development" });
    return { sent: false, error: "Invitations aren't sent from local development." };
  }

  let res: Response;
  try {
    res = await fetch(`${env.OIDC_ISSUER_URL}/api/client/invitations`, {
      method: "POST",
      headers: { ...headers(env), "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        ...(name ? { name } : {}),
        return_to: `${env.APP_URL}/auth/login?returnTo=${encodeURIComponent("/admin/")}`,
        subject: "Your invitation to edit the dotPublic website",
        html: body(name, inviter.name || inviter.email, role),
        reply_to: inviter.email,
      }),
    });
  } catch (err) {
    const error = `KF Auth couldn't be reached (${err instanceof Error ? err.message : String(err)}).`;
    await log({ sent: false, error });
    return { sent: false, error };
  }

  const answer = (await res.json().catch(() => ({}))) as {
    id?: string;
    expires_at?: string;
    error?: string;
  };
  if (res.status !== 201 || !answer.id) {
    const error = explain(res.status, answer.error);
    await log({ sent: false, error: `${res.status}: ${answer.error ?? error}` });
    return { sent: false, error };
  }
  await log({ sent: true, kfInvitationId: answer.id, expiresAt: answer.expires_at ?? null });
  return { sent: true, id: answer.id };
}

/** When each address was last sent an invitation (that KF Auth accepted for sending). */
export async function lastInvited(d: Db): Promise<Map<string, string>> {
  const rows = await d
    .select({ email: sql<string>`json_extract(${t.audit.detail}, '$.email')`, at: t.audit.at })
    .from(t.audit)
    .where(
      and(eq(t.audit.action, "user-invite"), sql`json_extract(${t.audit.detail}, '$.sent') = 1`),
    )
    .orderBy(desc(t.audit.id));
  const last = new Map<string, string>();
  for (const r of rows) if (!last.has(r.email)) last.set(r.email, r.at);
  return last;
}

/**
 * Withdraw the latest invitation to an address, if KF Auth still holds it: when someone is
 * removed before accepting. Best effort; an accepted or expired invitation is left as it is.
 */
export async function revokeInvitation(env: Env, d: Db, actorId: string, email: string) {
  if (isLocal(env)) return;
  const row = await d
    .select({ id: sql<string | null>`json_extract(${t.audit.detail}, '$.kfInvitationId')` })
    .from(t.audit)
    .where(
      and(
        eq(t.audit.action, "user-invite"),
        sql`json_extract(${t.audit.detail}, '$.email') = ${email}`,
        sql`json_extract(${t.audit.detail}, '$.sent') = 1`,
      ),
    )
    .orderBy(desc(t.audit.id))
    .get();
  if (!row?.id || !/^[\w-]+$/.test(row.id)) return;
  try {
    const res = await fetch(`${env.OIDC_ISSUER_URL}/api/client/invitations/${row.id}`, {
      method: "DELETE",
      headers: headers(env),
    });
    if (res.ok)
      await d.insert(t.audit).values({
        userId: actorId,
        action: "user-invite-revoke",
        detail: { email, kfInvitationId: row.id },
      });
  } catch (err) {
    console.error("revoking an invitation failed", err);
  }
}

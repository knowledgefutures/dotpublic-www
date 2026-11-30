import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "./env.ts";
import { sendInvitation } from "./invitations.ts";

const env = {
  APP_URL: "https://www.dotpublic.org",
  OIDC_ISSUER_URL: "https://auth.knowledgefutures.org",
  OIDC_CLIENT_ID: "dotpublic_www",
  OIDC_CLIENT_SECRET: "secret",
} as Env;

/** A stand-in for D1 that keeps what's written to the audit log. */
const fakeDb = () => {
  const logged: unknown[] = [];
  const d = { insert: () => ({ values: async (v: unknown) => void logged.push(v) }) };
  return { d: d as never, logged };
};
const inviter = { id: "u1", name: "Travis Rich", email: "travis@example.org" };

afterEach(() => vi.unstubAllGlobals());

describe("invitations", () => {
  it("asks KF Auth with the client's credentials, and comes back through sign-in", async () => {
    const fetch = vi.fn(async () =>
      Response.json({ id: "inv_1", expires_at: "2026-12-14T00:00:00Z" }, { status: 201 }),
    );
    vi.stubGlobal("fetch", fetch);
    const { d, logged } = fakeDb();
    const r = await sendInvitation(env, d, {
      inviter,
      email: "jake@example.org",
      name: "Jake <b>",
      role: "editor",
    });
    expect(r).toEqual({ sent: true, id: "inv_1" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://auth.knowledgefutures.org/api/client/invitations");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${btoa("dotpublic_www:secret")}`,
    );
    const body = JSON.parse(init.body as string);
    expect(body.return_to).toBe("https://www.dotpublic.org/auth/login?returnTo=%2Fadmin%2F");
    expect(body.reply_to).toBe("travis@example.org");
    expect(body.html).toContain('href="{{invitation_url}}"');
    expect(body.html).toContain("Hello Jake &#60;b&#62;,");
    expect(body.html).toContain("as an editor");
    expect(logged[0]).toMatchObject({
      action: "user-invite",
      detail: { email: "jake@example.org", sent: true, kfInvitationId: "inv_1" },
    });
  });

  it("says why when KF Auth refuses, and logs it", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ error: "Invitations are not enabled for this client" }, { status: 403 }),
    );
    const { d, logged } = fakeDb();
    const r = await sendInvitation(env, d, {
      inviter,
      email: "jake@example.org",
      name: "jake@example.org",
      role: "admin",
    });
    expect(r).toEqual({
      sent: false,
      error: "Invitations aren't turned on for this site in the KF Console yet.",
    });
    expect(logged[0]).toMatchObject({ detail: { sent: false } });
  });

  it("sends nothing from local development", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { d } = fakeDb();
    const r = await sendInvitation({ ...env, APP_URL: "http://localhost:4760" }, d, {
      inviter,
      email: "jake@example.org",
      name: "",
      role: "editor",
    });
    expect(r.sent).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});

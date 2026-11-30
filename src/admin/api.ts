// The admin's calls to /api/admin, and the shapes it gets back.

import type { AssetRef } from "../shared/asset-ref.ts";

export type Json = Record<string, any>;
export type Schema = Json;
export type Role = "admin" | "editor" | "none";
export type User = { id: string; email: string; name: string; role: Role; personId: string | null };
export type DraftSummary = {
  type: string;
  id: string;
  label: string;
  /** The record it's published with: a section's page, or itself. */
  group: { type: string; id: string; label: string };
  kind: "new" | "change" | "delete";
  /** For a new page, standard or news item: where it goes live. */
  path: string | null;
  updatedBy: string;
  updatedAt: string;
  problems: string[];
};
export type PendingChange = {
  type: string;
  id: string;
  label: string;
  change: "added" | "updated" | "removed";
};
export type Release = {
  id: number;
  createdAt: string;
  note: string | null;
  userId: string | null;
  userName: string | null;
  semver: string | null;
};
export type ReleaseDetail = Release & {
  /** Its changes by what they're published with: a page and its sections. */
  groups: {
    key: string;
    type: string;
    id: string;
    label: string;
    changes: {
      type: string;
      id: string;
      label: string;
      change: "added" | "updated" | "removed";
      /** The later publish that changed it again, which has to be undone first. */
      later: number | null;
    }[];
  }[];
};
export type Version = {
  semver: string;
  seq: number;
  hash: string;
  createdAt: string;
  message: string | null;
};
export type PushMode = "manual" | "daily";
export type Overview = {
  head: { semver: string; hash: string } | null;
  lastSync: string | null;
  lastPush: { at: string; semver: string; by: string } | null;
  pushMode: PushMode;
  pending: PendingChange[];
  pullConflicts: string[];
  releases: Release[];
  collection: { name: string; url: string; visibility?: string; ark?: string | null };
  drafts: DraftSummary[];
  conflicts: string[];
  versions: Version[];
};
export type RecordRow = {
  id: string;
  label: string;
  locale: string | null;
  draft: "new" | "change" | "delete" | null;
  /** The record as it would be published: its draft if it has one. */
  data: Json;
};
export type DraftWrite = { type: string; id: string; data: Json | null };
export type RecordDetail = {
  type: string;
  id: string;
  published: Json | null;
  hash: string | null;
  draft: { data: Json | null; baseHash: string | null; updatedAt: string } | null;
};
export type PageGroup = {
  group: string;
  type: string;
  route: string;
  items: Record<string, { id: string; title: string; status: string | null; draft: string | null }>;
};
export type Pages = {
  locales: string[];
  languages: { locale: string; label: string }[];
  groups: PageGroup[];
};
export type Activity = {
  id: number;
  at: string;
  user: string | null;
  action: string;
  detail: Json | null;
};

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  raw?: { type: string; bytes: ArrayBuffer },
): Promise<T> {
  const res = await fetch(`/api/admin${path}`, {
    method,
    headers: raw
      ? { "content-type": raw.type }
      : body !== undefined
        ? { "content-type": "application/json" }
        : {},
    body: raw ? raw.bytes : body !== undefined ? JSON.stringify(body) : null,
  });
  if (res.status === 401) {
    location.href = `/auth/login?returnTo=${encodeURIComponent(location.pathname)}`;
    throw new ApiError("Signed out", 401);
  }
  const json = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok) throw new ApiError(json.error ?? `${res.status}`, res.status, json.details ?? []);
  return json as T;
}

const enc = encodeURIComponent;
export const api = {
  me: () => call<User>("GET", "/me"),
  overview: () => call<Overview>("GET", "/overview"),
  schemas: () => call<Record<string, Schema>>("GET", "/schemas"),
  records: (type: string) => call<RecordRow[]>("GET", `/records/${enc(type)}`),
  record: (type: string, id: string) =>
    call<RecordDetail>("GET", `/records/${enc(type)}/${enc(id)}`),
  saveDraft: (type: string, id: string, data: Json | null) =>
    call<{ ok: true; problems: string[] }>("PUT", `/drafts/${enc(type)}/${enc(id)}`, { data }),
  /** Several drafts, all or none; problems are keyed `type/id`. */
  saveDrafts: (drafts: DraftWrite[]) =>
    call<{ ok: true; problems: Record<string, string[]> }>("PUT", "/drafts", { drafts }),
  discardDraft: (type: string, id: string) =>
    call<{ ok: true }>("DELETE", `/drafts/${enc(type)}/${enc(id)}`),
  pages: () => call<Pages>("GET", "/pages"),
  upload: async (file: File) =>
    call<{
      file: AssetRef;
      mediaType: string;
      bytes: number;
      width?: number;
      height?: number;
    }>("POST", `/upload?${new URLSearchParams({ name: file.name })}`, undefined, {
      type: file.type || "application/octet-stream",
      bytes: await file.arrayBuffer(),
    }),
  /** Drafts → the site. */
  /** `only`: the drafts to publish, as `Type/id`; the rest stay drafts. */
  publish: (note: string, only?: string[]) =>
    call<{ release: number; records: number; deletes: number }>("POST", "/publish", {
      note,
      only,
    }),
  release: (id: number) => call<ReleaseDetail>("GET", `/releases/${id}`),
  /** Undo some of a publish's changes, as a new publish; what came off the site becomes drafts. */
  undo: (release: number, keys: string[], note: string) =>
    call<{ release: number; records: number }>("POST", `/releases/${release}/undo`, {
      keys,
      note,
    }),
  /** Take a record (a page with its sections) off the site, keeping it as drafts. */
  unpublish: (type: string, id: string, note: string) =>
    call<{ release: number; records: number }>("POST", `/unpublish/${enc(type)}/${enc(id)}`, {
      note,
    }),
  /** The site → Underlay. */
  push: (note?: string) =>
    call<
      | {
          semver: string;
          hash: string;
          changes: { added: number; removed: number; updated: number };
        }
      | { nothing: true }
    >("POST", "/push", { note }),
  setPushMode: (mode: PushMode) => call<{ mode: PushMode }>("PUT", "/settings/push-mode", { mode }),
  sync: () =>
    call<{ from: string | null; to: string; versions: number; files: number; conflicts: string[] }>(
      "POST",
      "/sync",
    ),
  history: () =>
    call<{ releases: Release[]; versions: Version[]; audit: Activity[] }>("GET", "/history"),
  users: () =>
    call<
      (User & {
        lastSeenAt: string | null;
        createdAt: string;
        sub: string | null;
        /** When KF Auth last emailed them an invitation. */
        invitedAt: string | null;
      })[]
    >("GET", "/users"),
  addUser: (u: {
    email: string;
    name?: string;
    role: Role;
    personId?: string | null;
    sendInvitation?: boolean;
  }) =>
    call<{
      id: string;
      email: string;
      role: Role;
      invitation: { sent: true; id: string } | { sent: false; error: string } | null;
    }>("POST", "/users", u),
  inviteUser: (id: string) =>
    call<{ sent: true; id: string }>("POST", `/users/${enc(id)}/invitation`),
  removeUser: (id: string) => call<{ ok: true }>("DELETE", `/users/${enc(id)}`),
  updateUser: (id: string, patch: { role?: Role; personId?: string | null }) =>
    call<{ ok: true }>("PATCH", `/users/${enc(id)}`, patch),
};

/** A record's current state for editing: the draft if there is one, else what's published. */
export const editable = (r: RecordDetail) => (r.draft ? r.draft.data : r.published);

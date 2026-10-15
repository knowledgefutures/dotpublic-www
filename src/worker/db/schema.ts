// D1 tables. Three states of the content:
//   drafts   editors' unpublished edits
//   records  what's published on the site
//   underlay what's in the Underlay collection's head (by hash); records that differ from
//            it are waiting for the next push
// Each publish is a release, with the records it changed; a push bundles the releases since
// the last one into one Underlay version.

import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** What the site shows: every published record. */
export const records = sqliteTable(
  "records",
  {
    type: text("type").notNull(),
    id: text("id").notNull(),
    data: text("data", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [primaryKey({ columns: [t.type, t.id] })],
);

/** The records in the Underlay head, by hash. */
export const underlay = sqliteTable(
  "underlay",
  {
    type: text("type").notNull(),
    id: text("id").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [primaryKey({ columns: [t.type, t.id] })],
);

/** The Underlay head's type set. */
export const schemas = sqliteTable("schemas", {
  type: text("type").primaryKey(),
  schema: text("schema", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
});

/** The Underlay version log, oldest first by seq. */
export const versions = sqliteTable("versions", {
  semver: text("semver").primaryKey(),
  seq: integer("seq").notNull().unique(),
  hash: text("hash").notNull(),
  createdAt: text("created_at").notNull(),
  message: text("message"),
});

/**
 * Publishes to the site, oldest first. One made here has a user and, once pushed, the
 * Underlay version it went out in; one pulled from a version pushed elsewhere has that
 * version from the start.
 */
export const releases = sqliteTable("releases", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAt: text("created_at").notNull(),
  note: text("note"),
  userId: text("user_id"),
  userName: text("user_name"),
  semver: text("semver"),
});

/** Each record's state after each release it changed in (data null when removed). */
export const changes = sqliteTable(
  "changes",
  {
    release: integer("release_id").notNull(),
    type: text("type").notNull(),
    id: text("id").notNull(),
    change: text("change", { enum: ["added", "updated", "removed"] }).notNull(),
    hash: text("hash"),
    data: text("data", { mode: "json" }).$type<Record<string, unknown> | null>(),
  },
  (t) => [
    primaryKey({ columns: [t.release, t.type, t.id] }),
    index("changes_record").on(t.type, t.id),
  ],
);

/**
 * Unpublished edits. `data` null deletes the record. `baseHash` is the published record's
 * hash when the draft started (null for a new record); if it changes underneath (a push
 * from elsewhere pulled in), the draft is a conflict until someone looks at it.
 */
export const drafts = sqliteTable(
  "drafts",
  {
    type: text("type").notNull(),
    id: text("id").notNull(),
    data: text("data", { mode: "json" }).$type<Record<string, unknown> | null>(),
    baseHash: text("base_hash"),
    updatedBy: text("updated_by").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.type, t.id] })],
);

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role", { enum: ["admin", "editor", "none"] })
    .notNull()
    .default("none"),
  /** The Person record published as `editedBy` when this user publishes. */
  personId: text("person_id"),
  sub: text("sub"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  lastSeenAt: text("last_seen_at"),
});

export const audit = sqliteTable(
  "audit",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: text("at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
    userId: text("user_id"),
    action: text("action").notNull(),
    detail: text("detail", { mode: "json" }).$type<Record<string, unknown>>(),
  },
  (t) => [index("audit_at").on(t.at)],
);

/** head (the Underlay head), live (the latest release), pushMode, lastSync, lastPush, conflicts. */
export const state = sqliteTable("state", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).$type<unknown>().notNull(),
});

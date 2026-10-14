// D1 tables. The published mirror (records, schemas, versions, changes) is always exactly
// what's on Underlay: only sync and publish write it. Editors write drafts.

import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** The head version's records. */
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

/** The head version's type set. */
export const schemas = sqliteTable("schemas", {
  type: text("type").primaryKey(),
  schema: text("schema", { mode: "json" }).$type<Record<string, unknown>>().notNull(),
});

/** The version log, oldest first by seq. */
export const versions = sqliteTable("versions", {
  semver: text("semver").primaryKey(),
  seq: integer("seq").notNull().unique(),
  hash: text("hash").notNull(),
  createdAt: text("created_at").notNull(),
  message: text("message"),
});

/** Each record's state after each version it changed in (data null when removed). */
export const changes = sqliteTable(
  "changes",
  {
    semver: text("semver").notNull(),
    type: text("type").notNull(),
    id: text("id").notNull(),
    change: text("change", { enum: ["added", "updated", "removed"] }).notNull(),
    hash: text("hash"),
    data: text("data", { mode: "json" }).$type<Record<string, unknown> | null>(),
  },
  (t) => [
    primaryKey({ columns: [t.semver, t.type, t.id] }),
    index("changes_record").on(t.type, t.id),
  ],
);

/**
 * Unpublished edits. `data` null deletes the record. `baseHash` is the record's hash when
 * the draft started (null for a new record); if the head moves underneath, the draft is a
 * conflict until someone looks at it.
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

/** head (semver, hash), lastSync, salt-free bits of collection info. */
export const state = sqliteTable("state", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" }).$type<unknown>().notNull(),
});

CREATE TABLE `audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`user_id` text,
	`action` text NOT NULL,
	`detail` text
);
--> statement-breakpoint
CREATE INDEX `audit_at` ON `audit` (`at`);--> statement-breakpoint
CREATE TABLE `changes` (
	`semver` text NOT NULL,
	`type` text NOT NULL,
	`id` text NOT NULL,
	`change` text NOT NULL,
	`hash` text,
	`data` text,
	PRIMARY KEY(`semver`, `type`, `id`)
);
--> statement-breakpoint
CREATE INDEX `changes_record` ON `changes` (`type`,`id`);--> statement-breakpoint
CREATE TABLE `drafts` (
	`type` text NOT NULL,
	`id` text NOT NULL,
	`data` text,
	`base_hash` text,
	`updated_by` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`type`, `id`)
);
--> statement-breakpoint
CREATE TABLE `records` (
	`type` text NOT NULL,
	`id` text NOT NULL,
	`data` text NOT NULL,
	`hash` text NOT NULL,
	PRIMARY KEY(`type`, `id`)
);
--> statement-breakpoint
CREATE TABLE `schemas` (
	`type` text PRIMARY KEY NOT NULL,
	`schema` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`role` text DEFAULT 'none' NOT NULL,
	`person_id` text,
	`sub` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`last_seen_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `versions` (
	`semver` text PRIMARY KEY NOT NULL,
	`seq` integer NOT NULL,
	`hash` text NOT NULL,
	`created_at` text NOT NULL,
	`message` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `versions_seq_unique` ON `versions` (`seq`);
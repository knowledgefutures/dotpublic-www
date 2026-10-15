-- Publish goes to the site; pushing to Underlay is its own step (2026-10-15).
-- Each Underlay version so far becomes a release; the records the site has are the ones
-- in the Underlay head, so `underlay` starts as a copy of their hashes.

CREATE TABLE `releases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` text NOT NULL,
	`note` text,
	`user_id` text,
	`user_name` text,
	`semver` text
);
--> statement-breakpoint
INSERT INTO `releases` (`created_at`, `note`, `semver`)
	SELECT `created_at`, `message`, `semver` FROM `versions` ORDER BY `seq`;
--> statement-breakpoint
CREATE TABLE `underlay` (
	`type` text NOT NULL,
	`id` text NOT NULL,
	`hash` text NOT NULL,
	PRIMARY KEY(`type`, `id`)
);
--> statement-breakpoint
INSERT INTO `underlay` (`type`, `id`, `hash`) SELECT `type`, `id`, `hash` FROM `records`;
--> statement-breakpoint
CREATE TABLE `__new_changes` (
	`release_id` integer NOT NULL,
	`type` text NOT NULL,
	`id` text NOT NULL,
	`change` text NOT NULL,
	`hash` text,
	`data` text,
	PRIMARY KEY(`release_id`, `type`, `id`)
);
--> statement-breakpoint
INSERT INTO `__new_changes` (`release_id`, `type`, `id`, `change`, `hash`, `data`)
	SELECT r.`id`, c.`type`, c.`id`, c.`change`, c.`hash`, c.`data`
	FROM `changes` c JOIN `releases` r ON r.`semver` = c.`semver`;
--> statement-breakpoint
DROP TABLE `changes`;
--> statement-breakpoint
ALTER TABLE `__new_changes` RENAME TO `changes`;
--> statement-breakpoint
CREATE INDEX `changes_record` ON `changes` (`type`,`id`);
--> statement-breakpoint
INSERT INTO `state` (`key`, `value`) SELECT 'live', json_object('release', coalesce(max(`id`), 0)) FROM `releases` WHERE true
	ON CONFLICT(`key`) DO NOTHING;
--> statement-breakpoint
INSERT INTO `state` (`key`, `value`) VALUES ('pushMode', '"manual"') ON CONFLICT(`key`) DO NOTHING;

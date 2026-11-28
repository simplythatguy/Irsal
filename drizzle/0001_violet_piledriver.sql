CREATE TABLE `campaign_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`brand_brief` text DEFAULT '' NOT NULL,
	`pinned` integer DEFAULT 0 NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `campaigns` ADD `group_id` text REFERENCES campaign_groups(id);--> statement-breakpoint
CREATE INDEX `campaigns_group_updated` ON `campaigns` (`group_id`,`updated_at`);
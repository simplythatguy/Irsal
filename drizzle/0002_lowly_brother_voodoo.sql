CREATE TABLE `auth_rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`window` integer NOT NULL,
	`count` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `studio_users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`workos_id` text,
	`enabled` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `studio_users_email_unique` ON `studio_users` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `studio_users_workos_id_unique` ON `studio_users` (`workos_id`);--> statement-breakpoint
ALTER TABLE `campaign_groups` ADD `owner_id` text DEFAULT 'irsal-owner' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `owner_id` text DEFAULT 'irsal-owner' NOT NULL;--> statement-breakpoint
CREATE INDEX `campaigns_owner_updated` ON `campaigns` (`owner_id`,`updated_at`);

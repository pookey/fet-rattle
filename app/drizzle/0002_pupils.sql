CREATE TABLE `pupils` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`timetable_id` text NOT NULL,
	`name` text NOT NULL,
	`code` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `orgs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`timetable_id`) REFERENCES `timetables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pupils_timetable` ON `pupils` (`timetable_id`);--> statement-breakpoint
ALTER TABLE `revisions` ADD `pupils` text;
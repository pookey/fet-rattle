ALTER TABLE `timetables` ADD `published_job_id` text;--> statement-breakpoint
ALTER TABLE `timetables` ADD `published_link` text;--> statement-breakpoint
ALTER TABLE `timetables` ADD `published_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `timetables_published_link_unique` ON `timetables` (`published_link`);
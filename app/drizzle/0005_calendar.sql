ALTER TABLE `timetables` ADD `calendar` text;--> statement-breakpoint
ALTER TABLE `timetables` ADD `calendar_version` integer DEFAULT 0 NOT NULL;
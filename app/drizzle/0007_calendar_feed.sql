ALTER TABLE `timetables` ADD `feed_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `timetables_feed_key_unique` ON `timetables` (`feed_key`);--> statement-breakpoint
UPDATE `timetables` SET `feed_key` = lower(hex(randomblob(18))) WHERE `published_link` IS NOT NULL;

CREATE TABLE `leaderboard_settings` (
	`student_id` bigint unsigned NOT NULL,
	`hide_name` boolean NOT NULL DEFAULT false,
	`updated_by` bigint unsigned,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `leaderboard_settings_student_id` PRIMARY KEY(`student_id`)
);
--> statement-breakpoint
CREATE TABLE `points_ledger` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`reason` enum('attendance','late','homework_on_time','homework_late','practice_day','streak_bonus','test_score') NOT NULL,
	`points` int NOT NULL,
	`day` date NOT NULL,
	`source` varchar(40) NOT NULL,
	`detail` varchar(160),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `points_ledger_id` PRIMARY KEY(`id`),
	CONSTRAINT `points_source_uq` UNIQUE(`student_id`,`source`)
);
--> statement-breakpoint
CREATE TABLE `student_badges` (
	`student_id` bigint unsigned NOT NULL,
	`badge` enum('practice_streak_7','practice_streak_30','full_marks','perfect_attendance','homework_hero','points_500','points_1000') NOT NULL,
	`earned_on` date NOT NULL,
	`detail` varchar(160),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `student_badges_student_id_badge_pk` PRIMARY KEY(`student_id`,`badge`)
);
--> statement-breakpoint
ALTER TABLE `leaderboard_settings` ADD CONSTRAINT `leaderboard_settings_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leaderboard_settings` ADD CONSTRAINT `leaderboard_settings_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `points_ledger` ADD CONSTRAINT `points_ledger_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `student_badges` ADD CONSTRAINT `student_badges_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `points_student_day_idx` ON `points_ledger` (`student_id`,`day`);--> statement-breakpoint
CREATE INDEX `points_day_idx` ON `points_ledger` (`day`);
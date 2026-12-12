CREATE TABLE `qr_scans` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`session_id` bigint unsigned NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`user_id` bigint unsigned,
	`status` enum('present','late') NOT NULL,
	`device_id` varchar(64),
	`scanned_at` datetime(3) NOT NULL,
	CONSTRAINT `qr_scans_id` PRIMARY KEY(`id`),
	CONSTRAINT `qr_scans_session_student_uq` UNIQUE(`session_id`,`student_id`)
);
--> statement-breakpoint
CREATE TABLE `qr_windows` (
	`session_id` bigint unsigned NOT NULL,
	`secret` varchar(64) NOT NULL,
	`opened_by` bigint unsigned,
	`opened_at` datetime(3) NOT NULL,
	`closes_at` datetime(3) NOT NULL,
	`closed_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `qr_windows_session_id` PRIMARY KEY(`session_id`)
);
--> statement-breakpoint
ALTER TABLE `qr_scans` ADD CONSTRAINT `qr_scans_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `qr_scans` ADD CONSTRAINT `qr_scans_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `qr_scans` ADD CONSTRAINT `qr_scans_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `qr_windows` ADD CONSTRAINT `qr_windows_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `qr_windows` ADD CONSTRAINT `qr_windows_opened_by_users_id_fk` FOREIGN KEY (`opened_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `qr_scans_device_idx` ON `qr_scans` (`session_id`,`device_id`);
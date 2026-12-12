CREATE TABLE `attendance` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`session_id` bigint unsigned NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`status` enum('present','absent','late','excused') NOT NULL,
	`note` varchar(200),
	`marked_by` bigint unsigned,
	`alerted_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `attendance_id` PRIMARY KEY(`id`),
	CONSTRAINT `attendance_session_student_uq` UNIQUE(`session_id`,`student_id`)
);
--> statement-breakpoint
CREATE TABLE `attendance_sheets` (
	`session_id` bigint unsigned NOT NULL,
	`marked_by` bigint unsigned,
	`marked_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `attendance_sheets_session_id` PRIMARY KEY(`session_id`)
);
--> statement-breakpoint
ALTER TABLE `attendance` ADD CONSTRAINT `attendance_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attendance` ADD CONSTRAINT `attendance_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attendance` ADD CONSTRAINT `attendance_marked_by_users_id_fk` FOREIGN KEY (`marked_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attendance_sheets` ADD CONSTRAINT `attendance_sheets_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attendance_sheets` ADD CONSTRAINT `attendance_sheets_marked_by_users_id_fk` FOREIGN KEY (`marked_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `attendance_student_idx` ON `attendance` (`student_id`);
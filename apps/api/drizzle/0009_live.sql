CREATE TABLE `live_joins` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`session_id` bigint unsigned NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`user_id` bigint unsigned,
	`first_join_at` datetime(3) NOT NULL,
	`last_join_at` datetime(3) NOT NULL,
	`joins` int NOT NULL DEFAULT 1,
	CONSTRAINT `live_joins_id` PRIMARY KEY(`id`),
	CONSTRAINT `live_joins_session_student_uq` UNIQUE(`session_id`,`student_id`)
);
--> statement-breakpoint
CREATE TABLE `live_links` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`slot_id` bigint unsigned,
	`session_id` bigint unsigned,
	`provider` enum('zoom','meet','youtube','teams','other') NOT NULL,
	`url` varchar(500) NOT NULL,
	`passcode` varchar(50),
	`auto_attendance` boolean NOT NULL DEFAULT true,
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `live_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `live_links_slot_uq` UNIQUE(`slot_id`),
	CONSTRAINT `live_links_session_uq` UNIQUE(`session_id`)
);
--> statement-breakpoint
CREATE TABLE `live_session_log` (
	`session_id` bigint unsigned NOT NULL,
	`reminded_at` datetime(3),
	`auto_marked_at` datetime(3),
	`attendance_checked_at` datetime(3),
	`recording_material_id` bigint unsigned,
	CONSTRAINT `live_session_log_session_id` PRIMARY KEY(`session_id`)
);
--> statement-breakpoint
ALTER TABLE `live_joins` ADD CONSTRAINT `live_joins_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `live_joins` ADD CONSTRAINT `live_joins_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `live_joins` ADD CONSTRAINT `live_joins_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `live_links` ADD CONSTRAINT `live_links_slot_id_timetable_slots_id_fk` FOREIGN KEY (`slot_id`) REFERENCES `timetable_slots`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `live_links` ADD CONSTRAINT `live_links_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `live_links` ADD CONSTRAINT `live_links_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `live_session_log` ADD CONSTRAINT `live_session_log_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `live_session_log` ADD CONSTRAINT `live_session_log_recording_material_id_materials_id_fk` FOREIGN KEY (`recording_material_id`) REFERENCES `materials`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `live_joins_student_idx` ON `live_joins` (`student_id`);
CREATE TABLE `doubt_messages` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`doubt_id` bigint unsigned NOT NULL,
	`author_id` bigint unsigned,
	`from_staff` boolean NOT NULL,
	`body` text,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `doubt_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `doubts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`batch_id` bigint unsigned,
	`subject_id` bigint unsigned NOT NULL,
	`chapter_id` bigint unsigned,
	`text` text NOT NULL,
	`keywords` varchar(1000) NOT NULL DEFAULT '',
	`status` enum('open','answered','resolved') NOT NULL DEFAULT 'open',
	`assigned_to` bigint unsigned,
	`asked_by` bigint unsigned,
	`first_answered_at` datetime(3),
	`first_answered_by` bigint unsigned,
	`resolved_at` datetime(3),
	`last_activity_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `doubts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `material_batches` (
	`material_id` bigint unsigned NOT NULL,
	`batch_id` bigint unsigned NOT NULL,
	CONSTRAINT `material_batches_material_id_batch_id_pk` PRIMARY KEY(`material_id`,`batch_id`)
);
--> statement-breakpoint
CREATE TABLE `materials` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`chapter_id` bigint unsigned,
	`title` varchar(160) NOT NULL,
	`description` text,
	`kind` enum('notes','dpp','pdf','video','link') NOT NULL,
	`url` varchar(500),
	`video_provider` enum('youtube','vdocipher'),
	`video_ref` varchar(200),
	`duration_seconds` int,
	`published` boolean NOT NULL DEFAULT true,
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `materials_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `video_progress` (
	`material_id` bigint unsigned NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`position_seconds` int NOT NULL DEFAULT 0,
	`watched_seconds` int NOT NULL DEFAULT 0,
	`completed_at` datetime(3),
	`last_watched_at` datetime(3) NOT NULL,
	CONSTRAINT `video_progress_material_id_student_id_pk` PRIMARY KEY(`material_id`,`student_id`)
);
--> statement-breakpoint
ALTER TABLE `files` MODIFY COLUMN `purpose` enum('homework','submission','notice','material','doubt_message');--> statement-breakpoint
ALTER TABLE `doubt_messages` ADD CONSTRAINT `doubt_messages_doubt_id_doubts_id_fk` FOREIGN KEY (`doubt_id`) REFERENCES `doubts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `doubt_messages` ADD CONSTRAINT `doubt_messages_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `doubts` ADD CONSTRAINT `doubts_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `doubts` ADD CONSTRAINT `doubts_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `doubts` ADD CONSTRAINT `doubts_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `doubts` ADD CONSTRAINT `doubts_chapter_id_chapters_id_fk` FOREIGN KEY (`chapter_id`) REFERENCES `chapters`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `doubts` ADD CONSTRAINT `doubts_assigned_to_users_id_fk` FOREIGN KEY (`assigned_to`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `doubts` ADD CONSTRAINT `doubts_asked_by_users_id_fk` FOREIGN KEY (`asked_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `doubts` ADD CONSTRAINT `doubts_first_answered_by_users_id_fk` FOREIGN KEY (`first_answered_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `material_batches` ADD CONSTRAINT `material_batches_material_id_materials_id_fk` FOREIGN KEY (`material_id`) REFERENCES `materials`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `material_batches` ADD CONSTRAINT `material_batches_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `materials` ADD CONSTRAINT `materials_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `materials` ADD CONSTRAINT `materials_chapter_id_chapters_id_fk` FOREIGN KEY (`chapter_id`) REFERENCES `chapters`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `materials` ADD CONSTRAINT `materials_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `video_progress` ADD CONSTRAINT `video_progress_material_id_materials_id_fk` FOREIGN KEY (`material_id`) REFERENCES `materials`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `video_progress` ADD CONSTRAINT `video_progress_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `doubt_messages_doubt_idx` ON `doubt_messages` (`doubt_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `doubts_status_idx` ON `doubts` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `doubts_assigned_idx` ON `doubts` (`assigned_to`,`status`);--> statement-breakpoint
CREATE INDEX `doubts_student_idx` ON `doubts` (`student_id`);--> statement-breakpoint
CREATE INDEX `doubts_subject_idx` ON `doubts` (`subject_id`,`chapter_id`);--> statement-breakpoint
CREATE INDEX `material_batches_batch_idx` ON `material_batches` (`batch_id`);--> statement-breakpoint
CREATE INDEX `materials_subject_idx` ON `materials` (`subject_id`,`chapter_id`);--> statement-breakpoint
CREATE INDEX `materials_created_idx` ON `materials` (`created_at`);--> statement-breakpoint
CREATE INDEX `video_progress_student_idx` ON `video_progress` (`student_id`);
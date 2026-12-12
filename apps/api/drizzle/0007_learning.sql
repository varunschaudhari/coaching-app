CREATE TABLE `files` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`storage_key` varchar(200) NOT NULL,
	`name` varchar(200) NOT NULL,
	`mime` varchar(120) NOT NULL,
	`size` int NOT NULL,
	`sha256` varchar(64) NOT NULL,
	`uploaded_by` bigint unsigned,
	`purpose` enum('homework','submission','notice'),
	`ref_id` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `files_id` PRIMARY KEY(`id`),
	CONSTRAINT `files_key_uq` UNIQUE(`storage_key`)
);
--> statement-breakpoint
CREATE TABLE `homework` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`title` varchar(160) NOT NULL,
	`description` text,
	`assigned_on` date NOT NULL,
	`due_date` date NOT NULL,
	`max_marks` decimal(7,2),
	`allow_late` boolean NOT NULL DEFAULT true,
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `homework_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `homework_batches` (
	`homework_id` bigint unsigned NOT NULL,
	`batch_id` bigint unsigned NOT NULL,
	CONSTRAINT `homework_batches_homework_id_batch_id_pk` PRIMARY KEY(`homework_id`,`batch_id`)
);
--> statement-breakpoint
CREATE TABLE `homework_submissions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`homework_id` bigint unsigned NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`status` enum('submitted','late','checked','returned') NOT NULL,
	`text` text,
	`submitted_at` datetime(3),
	`submitted_by` bigint unsigned,
	`grade` varchar(2),
	`marks` decimal(7,2),
	`remark` varchar(500),
	`checked_at` datetime(3),
	`checked_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `homework_submissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `hw_sub_uq` UNIQUE(`homework_id`,`student_id`)
);
--> statement-breakpoint
CREATE TABLE `notice_recipients` (
	`notice_id` bigint unsigned NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`read_at` datetime(3),
	CONSTRAINT `notice_recipients_notice_id_user_id_pk` PRIMARY KEY(`notice_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `notices` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`title` varchar(120) NOT NULL,
	`body` text NOT NULL,
	`audience` enum('everyone','families','staff','batches','courses') NOT NULL,
	`batch_ids` longtext NOT NULL,
	`course_ids` longtext NOT NULL,
	`to_students` boolean NOT NULL DEFAULT true,
	`to_parents` boolean NOT NULL DEFAULT true,
	`channels` longtext NOT NULL,
	`pinned` boolean NOT NULL DEFAULT false,
	`expires_on` date,
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `notices_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `syllabus_coverage` (
	`batch_id` bigint unsigned NOT NULL,
	`topic_id` bigint unsigned NOT NULL,
	`covered_on` date NOT NULL,
	`session_id` bigint unsigned,
	`marked_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `syllabus_coverage_batch_id_topic_id_pk` PRIMARY KEY(`batch_id`,`topic_id`)
);
--> statement-breakpoint
ALTER TABLE `files` ADD CONSTRAINT `files_uploaded_by_users_id_fk` FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `homework` ADD CONSTRAINT `homework_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `homework` ADD CONSTRAINT `homework_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `homework_batches` ADD CONSTRAINT `homework_batches_homework_id_homework_id_fk` FOREIGN KEY (`homework_id`) REFERENCES `homework`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `homework_batches` ADD CONSTRAINT `homework_batches_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `homework_submissions` ADD CONSTRAINT `homework_submissions_homework_id_homework_id_fk` FOREIGN KEY (`homework_id`) REFERENCES `homework`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `homework_submissions` ADD CONSTRAINT `homework_submissions_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `homework_submissions` ADD CONSTRAINT `homework_submissions_submitted_by_users_id_fk` FOREIGN KEY (`submitted_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `homework_submissions` ADD CONSTRAINT `homework_submissions_checked_by_users_id_fk` FOREIGN KEY (`checked_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notice_recipients` ADD CONSTRAINT `notice_recipients_notice_id_notices_id_fk` FOREIGN KEY (`notice_id`) REFERENCES `notices`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notice_recipients` ADD CONSTRAINT `notice_recipients_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notices` ADD CONSTRAINT `notices_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `syllabus_coverage` ADD CONSTRAINT `syllabus_coverage_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `syllabus_coverage` ADD CONSTRAINT `syllabus_coverage_topic_id_topics_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `syllabus_coverage` ADD CONSTRAINT `syllabus_coverage_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `syllabus_coverage` ADD CONSTRAINT `syllabus_coverage_marked_by_users_id_fk` FOREIGN KEY (`marked_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `files_ref_idx` ON `files` (`purpose`,`ref_id`);--> statement-breakpoint
CREATE INDEX `homework_due_idx` ON `homework` (`due_date`);--> statement-breakpoint
CREATE INDEX `hw_batches_batch_idx` ON `homework_batches` (`batch_id`);--> statement-breakpoint
CREATE INDEX `hw_sub_student_idx` ON `homework_submissions` (`student_id`);--> statement-breakpoint
CREATE INDEX `notice_rcpt_user_idx` ON `notice_recipients` (`user_id`);--> statement-breakpoint
CREATE INDEX `notices_created_idx` ON `notices` (`created_at`);
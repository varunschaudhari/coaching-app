CREATE TABLE `questions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`chapter_id` bigint unsigned,
	`topic_id` bigint unsigned,
	`type` enum('single','multiple','numeric','subjective') NOT NULL,
	`difficulty` enum('easy','medium','hard') NOT NULL DEFAULT 'medium',
	`text` text NOT NULL,
	`options` longtext NOT NULL,
	`correct` longtext NOT NULL,
	`numeric_answer` decimal(16,4),
	`tolerance` decimal(12,4) NOT NULL DEFAULT 0,
	`solution` text,
	`marks` decimal(8,2) NOT NULL DEFAULT 4,
	`negative` decimal(8,2) NOT NULL DEFAULT 1,
	`tags` longtext NOT NULL,
	`source` varchar(120),
	`active` boolean NOT NULL DEFAULT true,
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `questions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `test_attempts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`test_id` bigint unsigned NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`started_at` datetime(3) NOT NULL,
	`ends_at` datetime(3) NOT NULL,
	`submitted_at` datetime(3),
	`answers` longtext NOT NULL,
	`review` longtext NOT NULL,
	`question_order` longtext NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `test_attempts_id` PRIMARY KEY(`id`),
	CONSTRAINT `test_attempts_uq` UNIQUE(`test_id`,`student_id`)
);
--> statement-breakpoint
CREATE TABLE `test_batches` (
	`test_id` bigint unsigned NOT NULL,
	`batch_id` bigint unsigned NOT NULL,
	CONSTRAINT `test_batches_test_id_batch_id_pk` PRIMARY KEY(`test_id`,`batch_id`)
);
--> statement-breakpoint
CREATE TABLE `test_questions` (
	`test_id` bigint unsigned NOT NULL,
	`question_id` bigint unsigned NOT NULL,
	`sort_order` int NOT NULL,
	`marks` decimal(8,2) NOT NULL,
	`negative` decimal(8,2) NOT NULL,
	CONSTRAINT `test_questions_test_id_question_id_pk` PRIMARY KEY(`test_id`,`question_id`)
);
--> statement-breakpoint
CREATE TABLE `test_results` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`test_id` bigint unsigned NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`absent` boolean NOT NULL DEFAULT false,
	`scores` longtext NOT NULL,
	`total` decimal(8,2),
	`percent` decimal(6,2),
	`rank` int,
	`subject_ranks` longtext NOT NULL,
	`entered_by` bigint unsigned,
	`notified_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `test_results_id` PRIMARY KEY(`id`),
	CONSTRAINT `test_results_uq` UNIQUE(`test_id`,`student_id`)
);
--> statement-breakpoint
CREATE TABLE `test_subjects` (
	`test_id` bigint unsigned NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`max_marks` decimal(8,2) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `test_subjects_test_id_subject_id_pk` PRIMARY KEY(`test_id`,`subject_id`)
);
--> statement-breakpoint
CREATE TABLE `tests` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(160) NOT NULL,
	`kind` enum('class','weekly','unit','mock','final') NOT NULL DEFAULT 'weekly',
	`mode` enum('offline','online') NOT NULL DEFAULT 'offline',
	`status` enum('draft','scheduled','published') NOT NULL DEFAULT 'draft',
	`date` date NOT NULL,
	`start_time` varchar(5),
	`duration_minutes` int NOT NULL DEFAULT 180,
	`instructions` text,
	`shuffle` boolean NOT NULL DEFAULT false,
	`created_by` bigint unsigned,
	`published_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `tests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `questions` ADD CONSTRAINT `questions_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `questions` ADD CONSTRAINT `questions_chapter_id_chapters_id_fk` FOREIGN KEY (`chapter_id`) REFERENCES `chapters`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `questions` ADD CONSTRAINT `questions_topic_id_topics_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `questions` ADD CONSTRAINT `questions_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_attempts` ADD CONSTRAINT `test_attempts_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_attempts` ADD CONSTRAINT `test_attempts_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_batches` ADD CONSTRAINT `test_batches_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_batches` ADD CONSTRAINT `test_batches_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_questions` ADD CONSTRAINT `test_questions_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_questions` ADD CONSTRAINT `test_questions_question_id_questions_id_fk` FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_results` ADD CONSTRAINT `test_results_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_results` ADD CONSTRAINT `test_results_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_results` ADD CONSTRAINT `test_results_entered_by_users_id_fk` FOREIGN KEY (`entered_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_subjects` ADD CONSTRAINT `test_subjects_test_id_tests_id_fk` FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `test_subjects` ADD CONSTRAINT `test_subjects_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tests` ADD CONSTRAINT `tests_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `questions_subject_idx` ON `questions` (`subject_id`,`chapter_id`);--> statement-breakpoint
CREATE INDEX `questions_topic_idx` ON `questions` (`topic_id`);--> statement-breakpoint
CREATE INDEX `test_batches_batch_idx` ON `test_batches` (`batch_id`);--> statement-breakpoint
CREATE INDEX `test_questions_q_idx` ON `test_questions` (`question_id`);--> statement-breakpoint
CREATE INDEX `test_results_student_idx` ON `test_results` (`student_id`);--> statement-breakpoint
CREATE INDEX `tests_date_idx` ON `tests` (`date`);
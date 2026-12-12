CREATE TABLE `practice_answers` (
	`set_id` bigint unsigned NOT NULL,
	`question_id` bigint unsigned NOT NULL,
	`answer` longtext NOT NULL,
	`correct` boolean,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `practice_answers_set_id_question_id_pk` PRIMARY KEY(`set_id`,`question_id`)
);
--> statement-breakpoint
CREATE TABLE `practice_sets` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`chapter_ids` longtext NOT NULL,
	`question_ids` longtext NOT NULL,
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`completed_at` datetime(3),
	CONSTRAINT `practice_sets_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `practice_answers` ADD CONSTRAINT `practice_answers_set_id_practice_sets_id_fk` FOREIGN KEY (`set_id`) REFERENCES `practice_sets`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `practice_answers` ADD CONSTRAINT `practice_answers_question_id_questions_id_fk` FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `practice_sets` ADD CONSTRAINT `practice_sets_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `practice_sets` ADD CONSTRAINT `practice_sets_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `practice_sets` ADD CONSTRAINT `practice_sets_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `practice_sets_student_idx` ON `practice_sets` (`student_id`,`created_at`);
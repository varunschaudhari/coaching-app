CREATE TABLE `ptm_event_batches` (
	`event_id` bigint unsigned NOT NULL,
	`batch_id` bigint unsigned NOT NULL,
	CONSTRAINT `ptm_event_batches_event_id_batch_id_pk` PRIMARY KEY(`event_id`,`batch_id`)
);
--> statement-breakpoint
CREATE TABLE `ptm_event_teachers` (
	`event_id` bigint unsigned NOT NULL,
	`teacher_id` bigint unsigned NOT NULL,
	CONSTRAINT `ptm_event_teachers_event_id_teacher_id_pk` PRIMARY KEY(`event_id`,`teacher_id`)
);
--> statement-breakpoint
CREATE TABLE `ptm_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`title` varchar(120) NOT NULL,
	`date` date NOT NULL,
	`start_time` varchar(5) NOT NULL,
	`end_time` varchar(5) NOT NULL,
	`slot_minutes` int NOT NULL,
	`gap_minutes` int NOT NULL DEFAULT 0,
	`mode` enum('in_person','video') NOT NULL DEFAULT 'in_person',
	`location` varchar(300),
	`notes` text,
	`status` enum('draft','published','cancelled') NOT NULL DEFAULT 'draft',
	`cancel_reason` varchar(300),
	`published_at` datetime(3),
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ptm_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `ptm_slots` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`event_id` bigint unsigned NOT NULL,
	`teacher_id` bigint unsigned NOT NULL,
	`start_time` varchar(5) NOT NULL,
	`end_time` varchar(5) NOT NULL,
	`status` enum('open','booked','blocked') NOT NULL DEFAULT 'open',
	`student_id` bigint unsigned,
	`booked_by` bigint unsigned,
	`booked_at` datetime(3),
	`note` varchar(300),
	`attended` boolean,
	`outcome` text,
	`reminded_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ptm_slots_id` PRIMARY KEY(`id`),
	CONSTRAINT `ptm_slots_teacher_time_uq` UNIQUE(`event_id`,`teacher_id`,`start_time`)
);
--> statement-breakpoint
ALTER TABLE `ptm_event_batches` ADD CONSTRAINT `ptm_event_batches_event_id_ptm_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `ptm_events`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ptm_event_batches` ADD CONSTRAINT `ptm_event_batches_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ptm_event_teachers` ADD CONSTRAINT `ptm_event_teachers_event_id_ptm_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `ptm_events`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ptm_event_teachers` ADD CONSTRAINT `ptm_event_teachers_teacher_id_users_id_fk` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ptm_events` ADD CONSTRAINT `ptm_events_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ptm_slots` ADD CONSTRAINT `ptm_slots_event_id_ptm_events_id_fk` FOREIGN KEY (`event_id`) REFERENCES `ptm_events`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ptm_slots` ADD CONSTRAINT `ptm_slots_teacher_id_users_id_fk` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ptm_slots` ADD CONSTRAINT `ptm_slots_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `ptm_slots` ADD CONSTRAINT `ptm_slots_booked_by_users_id_fk` FOREIGN KEY (`booked_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `ptm_event_teachers_teacher_idx` ON `ptm_event_teachers` (`teacher_id`);--> statement-breakpoint
CREATE INDEX `ptm_events_date_idx` ON `ptm_events` (`date`);--> statement-breakpoint
CREATE INDEX `ptm_slots_student_idx` ON `ptm_slots` (`student_id`);
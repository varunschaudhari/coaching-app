CREATE TABLE `academic_years` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(20) NOT NULL,
	`starts_on` date NOT NULL,
	`ends_on` date NOT NULL,
	`is_current` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `academic_years_id` PRIMARY KEY(`id`),
	CONSTRAINT `academic_years_name_uq` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `batch_teachers` (
	`batch_id` bigint unsigned NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`teacher_id` bigint unsigned NOT NULL,
	CONSTRAINT `batch_teachers_batch_id_subject_id_pk` PRIMARY KEY(`batch_id`,`subject_id`)
);
--> statement-breakpoint
CREATE TABLE `batches` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(80) NOT NULL,
	`code` varchar(20) NOT NULL,
	`course_id` bigint unsigned NOT NULL,
	`centre_id` bigint unsigned NOT NULL,
	`academic_year_id` bigint unsigned NOT NULL,
	`default_room_id` bigint unsigned,
	`mode` enum('offline','online','hybrid') NOT NULL DEFAULT 'offline',
	`starts_on` date NOT NULL,
	`ends_on` date NOT NULL,
	`capacity` int NOT NULL DEFAULT 40,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `batches_id` PRIMARY KEY(`id`),
	CONSTRAINT `batches_code_uq` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `centres` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`code` varchar(16) NOT NULL,
	`address` varchar(255),
	`phone` varchar(20),
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `centres_id` PRIMARY KEY(`id`),
	CONSTRAINT `centres_code_uq` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `chapters` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`name` varchar(160) NOT NULL,
	`level` varchar(20),
	`sort_order` int NOT NULL DEFAULT 0,
	`planned_hours` decimal(6,1) NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `chapters_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `class_sessions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`slot_id` bigint unsigned,
	`batch_id` bigint unsigned NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`teacher_id` bigint unsigned NOT NULL,
	`room_id` bigint unsigned,
	`date` date NOT NULL,
	`start_time` varchar(5) NOT NULL,
	`end_time` varchar(5) NOT NULL,
	`status` enum('scheduled','completed','cancelled') NOT NULL DEFAULT 'scheduled',
	`topic_id` bigint unsigned,
	`notes` varchar(1000),
	`cancel_reason` varchar(255),
	`origin_date` date,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `class_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `sessions_slot_origin_uq` UNIQUE(`slot_id`,`origin_date`)
);
--> statement-breakpoint
CREATE TABLE `course_subjects` (
	`course_id` bigint unsigned NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	CONSTRAINT `course_subjects_course_id_subject_id_pk` PRIMARY KEY(`course_id`,`subject_id`)
);
--> statement-breakpoint
CREATE TABLE `courses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`code` varchar(16) NOT NULL,
	`target` varchar(80),
	`description` text,
	`duration_months` int,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `courses_id` PRIMARY KEY(`id`),
	CONSTRAINT `courses_code_uq` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`centre_id` bigint unsigned NOT NULL,
	`name` varchar(60) NOT NULL,
	`capacity` int NOT NULL DEFAULT 40,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `rooms_id` PRIMARY KEY(`id`),
	CONSTRAINT `rooms_centre_name_uq` UNIQUE(`centre_id`,`name`)
);
--> statement-breakpoint
CREATE TABLE `subjects` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(80) NOT NULL,
	`code` varchar(16) NOT NULL,
	`color` varchar(7),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `subjects_id` PRIMARY KEY(`id`),
	CONSTRAINT `subjects_code_uq` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `timetable_slots` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`batch_id` bigint unsigned NOT NULL,
	`subject_id` bigint unsigned NOT NULL,
	`teacher_id` bigint unsigned NOT NULL,
	`room_id` bigint unsigned,
	`weekday` tinyint NOT NULL,
	`start_time` varchar(5) NOT NULL,
	`end_time` varchar(5) NOT NULL,
	`effective_from` date NOT NULL,
	`effective_to` date,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `timetable_slots_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `topics` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`chapter_id` bigint unsigned NOT NULL,
	`name` varchar(160) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `topics_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `batch_teachers` ADD CONSTRAINT `batch_teachers_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `batch_teachers` ADD CONSTRAINT `batch_teachers_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `batch_teachers` ADD CONSTRAINT `batch_teachers_teacher_id_users_id_fk` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `batches` ADD CONSTRAINT `batches_course_id_courses_id_fk` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `batches` ADD CONSTRAINT `batches_centre_id_centres_id_fk` FOREIGN KEY (`centre_id`) REFERENCES `centres`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `batches` ADD CONSTRAINT `batches_academic_year_id_academic_years_id_fk` FOREIGN KEY (`academic_year_id`) REFERENCES `academic_years`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `batches` ADD CONSTRAINT `batches_default_room_id_rooms_id_fk` FOREIGN KEY (`default_room_id`) REFERENCES `rooms`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chapters` ADD CONSTRAINT `chapters_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `class_sessions` ADD CONSTRAINT `class_sessions_slot_id_timetable_slots_id_fk` FOREIGN KEY (`slot_id`) REFERENCES `timetable_slots`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `class_sessions` ADD CONSTRAINT `class_sessions_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `class_sessions` ADD CONSTRAINT `class_sessions_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `class_sessions` ADD CONSTRAINT `class_sessions_teacher_id_users_id_fk` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `class_sessions` ADD CONSTRAINT `class_sessions_room_id_rooms_id_fk` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `class_sessions` ADD CONSTRAINT `class_sessions_topic_id_topics_id_fk` FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `course_subjects` ADD CONSTRAINT `course_subjects_course_id_courses_id_fk` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `course_subjects` ADD CONSTRAINT `course_subjects_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `rooms` ADD CONSTRAINT `rooms_centre_id_centres_id_fk` FOREIGN KEY (`centre_id`) REFERENCES `centres`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `timetable_slots` ADD CONSTRAINT `timetable_slots_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `timetable_slots` ADD CONSTRAINT `timetable_slots_subject_id_subjects_id_fk` FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `timetable_slots` ADD CONSTRAINT `timetable_slots_teacher_id_users_id_fk` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `timetable_slots` ADD CONSTRAINT `timetable_slots_room_id_rooms_id_fk` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `topics` ADD CONSTRAINT `topics_chapter_id_chapters_id_fk` FOREIGN KEY (`chapter_id`) REFERENCES `chapters`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `batch_teachers_teacher_idx` ON `batch_teachers` (`teacher_id`);--> statement-breakpoint
CREATE INDEX `batches_course_idx` ON `batches` (`course_id`);--> statement-breakpoint
CREATE INDEX `chapters_subject_idx` ON `chapters` (`subject_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `sessions_batch_date_idx` ON `class_sessions` (`batch_id`,`date`);--> statement-breakpoint
CREATE INDEX `sessions_teacher_date_idx` ON `class_sessions` (`teacher_id`,`date`);--> statement-breakpoint
CREATE INDEX `sessions_room_date_idx` ON `class_sessions` (`room_id`,`date`);--> statement-breakpoint
CREATE INDEX `slots_batch_idx` ON `timetable_slots` (`batch_id`,`weekday`);--> statement-breakpoint
CREATE INDEX `slots_teacher_idx` ON `timetable_slots` (`teacher_id`,`weekday`);--> statement-breakpoint
CREATE INDEX `slots_room_idx` ON `timetable_slots` (`room_id`,`weekday`);--> statement-breakpoint
CREATE INDEX `topics_chapter_idx` ON `topics` (`chapter_id`,`sort_order`);
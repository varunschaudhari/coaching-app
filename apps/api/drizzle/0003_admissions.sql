CREATE TABLE `demo_bookings` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`enquiry_id` bigint unsigned NOT NULL,
	`session_id` bigint unsigned NOT NULL,
	`status` enum('booked','attended','no_show','cancelled') NOT NULL DEFAULT 'booked',
	`feedback` varchar(1000),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `demo_bookings_id` PRIMARY KEY(`id`),
	CONSTRAINT `demo_enquiry_session_uq` UNIQUE(`enquiry_id`,`session_id`)
);
--> statement-breakpoint
CREATE TABLE `enquiries` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`student_name` varchar(120) NOT NULL,
	`parent_name` varchar(120),
	`phone` varchar(16) NOT NULL,
	`alt_phone` varchar(16),
	`email` varchar(160),
	`class_level` varchar(20),
	`school` varchar(120),
	`course_id` bigint unsigned,
	`centre_id` bigint unsigned,
	`source` varchar(24) NOT NULL DEFAULT 'walk_in',
	`referred_by` varchar(120),
	`status` enum('new','contacted','demo_booked','demo_done','negotiating','converted','lost') NOT NULL DEFAULT 'new',
	`lost_reason` varchar(255),
	`assigned_to` bigint unsigned,
	`next_follow_up_on` date,
	`last_contact_at` datetime(3),
	`notes` text,
	`student_id` bigint unsigned,
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `enquiries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `enquiry_follow_ups` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`enquiry_id` bigint unsigned NOT NULL,
	`by_user_id` bigint unsigned,
	`channel` varchar(16) NOT NULL,
	`outcome` varchar(1000) NOT NULL,
	`next_follow_up_on` date,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `enquiry_follow_ups_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `enrollments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`batch_id` bigint unsigned NOT NULL,
	`starts_on` date NOT NULL,
	`ends_on` date,
	`status` enum('active','completed','dropped') NOT NULL DEFAULT 'active',
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `enrollments_id` PRIMARY KEY(`id`),
	CONSTRAINT `enrollments_student_batch_uq` UNIQUE(`student_id`,`batch_id`)
);
--> statement-breakpoint
CREATE TABLE `guardians` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`email` varchar(160),
	`occupation` varchar(80),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `guardians_id` PRIMARY KEY(`id`),
	CONSTRAINT `guardians_user_uq` UNIQUE(`user_id`)
);
--> statement-breakpoint
CREATE TABLE `sequences` (
	`name` varchar(64) NOT NULL,
	`value` bigint unsigned NOT NULL DEFAULT 0,
	CONSTRAINT `sequences_name` PRIMARY KEY(`name`)
);
--> statement-breakpoint
CREATE TABLE `student_guardians` (
	`student_id` bigint unsigned NOT NULL,
	`guardian_id` bigint unsigned NOT NULL,
	`relation` enum('father','mother','guardian') NOT NULL DEFAULT 'guardian',
	`is_primary` boolean NOT NULL DEFAULT false,
	CONSTRAINT `student_guardians_student_id_guardian_id_pk` PRIMARY KEY(`student_id`,`guardian_id`)
);
--> statement-breakpoint
CREATE TABLE `students` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`user_id` bigint unsigned,
	`admission_no` varchar(24) NOT NULL,
	`name` varchar(120) NOT NULL,
	`dob` date,
	`gender` enum('male','female','other'),
	`class_level` varchar(20),
	`school` varchar(120),
	`board` varchar(40),
	`address` varchar(255),
	`city` varchar(60),
	`pincode` varchar(6),
	`blood_group` varchar(5),
	`medical_notes` varchar(500),
	`centre_id` bigint unsigned,
	`status` enum('active','on_hold','left','alumni') NOT NULL DEFAULT 'active',
	`joined_on` date NOT NULL,
	`left_on` date,
	`enquiry_id` bigint unsigned,
	`consent_whatsapp` boolean NOT NULL DEFAULT false,
	`consent_photo` boolean NOT NULL DEFAULT false,
	`consent_data` boolean NOT NULL DEFAULT false,
	`consent_recorded_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `students_id` PRIMARY KEY(`id`),
	CONSTRAINT `students_admission_no_uq` UNIQUE(`admission_no`),
	CONSTRAINT `students_user_uq` UNIQUE(`user_id`)
);
--> statement-breakpoint
ALTER TABLE `demo_bookings` ADD CONSTRAINT `demo_bookings_enquiry_id_enquiries_id_fk` FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `demo_bookings` ADD CONSTRAINT `demo_bookings_session_id_class_sessions_id_fk` FOREIGN KEY (`session_id`) REFERENCES `class_sessions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_course_id_courses_id_fk` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_centre_id_centres_id_fk` FOREIGN KEY (`centre_id`) REFERENCES `centres`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_assigned_to_users_id_fk` FOREIGN KEY (`assigned_to`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiries` ADD CONSTRAINT `enquiries_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiry_follow_ups` ADD CONSTRAINT `enquiry_follow_ups_enquiry_id_enquiries_id_fk` FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enquiry_follow_ups` ADD CONSTRAINT `enquiry_follow_ups_by_user_id_users_id_fk` FOREIGN KEY (`by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `enrollments` ADD CONSTRAINT `enrollments_batch_id_batches_id_fk` FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `guardians` ADD CONSTRAINT `guardians_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `student_guardians` ADD CONSTRAINT `student_guardians_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `student_guardians` ADD CONSTRAINT `student_guardians_guardian_id_guardians_id_fk` FOREIGN KEY (`guardian_id`) REFERENCES `guardians`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `students` ADD CONSTRAINT `students_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `students` ADD CONSTRAINT `students_centre_id_centres_id_fk` FOREIGN KEY (`centre_id`) REFERENCES `centres`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `students` ADD CONSTRAINT `students_enquiry_id_enquiries_id_fk` FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `demo_session_idx` ON `demo_bookings` (`session_id`);--> statement-breakpoint
CREATE INDEX `enquiries_phone_idx` ON `enquiries` (`phone`);--> statement-breakpoint
CREATE INDEX `enquiries_status_idx` ON `enquiries` (`status`,`next_follow_up_on`);--> statement-breakpoint
CREATE INDEX `enquiries_assigned_idx` ON `enquiries` (`assigned_to`,`next_follow_up_on`);--> statement-breakpoint
CREATE INDEX `enquiries_created_idx` ON `enquiries` (`created_at`);--> statement-breakpoint
CREATE INDEX `follow_ups_enquiry_idx` ON `enquiry_follow_ups` (`enquiry_id`);--> statement-breakpoint
CREATE INDEX `enrollments_batch_idx` ON `enrollments` (`batch_id`,`status`);--> statement-breakpoint
CREATE INDEX `student_guardians_guardian_idx` ON `student_guardians` (`guardian_id`);--> statement-breakpoint
CREATE INDEX `students_name_idx` ON `students` (`name`);--> statement-breakpoint
CREATE INDEX `students_status_idx` ON `students` (`status`);
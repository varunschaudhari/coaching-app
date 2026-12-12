CREATE TABLE `scholarship_candidates` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`scholarship_id` bigint unsigned NOT NULL,
	`roll_no` varchar(24) NOT NULL,
	`enquiry_id` bigint unsigned,
	`student_id` bigint unsigned,
	`student_name` varchar(120) NOT NULL,
	`name_key` varchar(120) NOT NULL,
	`parent_name` varchar(120),
	`phone` varchar(16) NOT NULL,
	`email` varchar(160),
	`class_level` varchar(20),
	`school` varchar(120),
	`centre_id` bigint unsigned,
	`fee_status` enum('not_needed','pending','paid') NOT NULL DEFAULT 'not_needed',
	`fee_paid` bigint NOT NULL DEFAULT 0,
	`fee_receipt_no` varchar(24),
	`fee_mode` varchar(16),
	`fee_reference` varchar(80),
	`gateway_order_id` varchar(64),
	`gateway_payment_id` varchar(64),
	`paid_at` datetime(3),
	`started_at` datetime(3),
	`ends_at` datetime(3),
	`submitted_at` datetime(3),
	`answers` longtext,
	`absent` boolean NOT NULL DEFAULT false,
	`score` decimal(8,2),
	`rank` int,
	`percentile` decimal(5,2),
	`slab_id` bigint unsigned,
	`percent_off` int,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `scholarship_candidates_id` PRIMARY KEY(`id`),
	CONSTRAINT `scholarship_candidates_roll_uq` UNIQUE(`scholarship_id`,`roll_no`),
	CONSTRAINT `scholarship_candidates_person_uq` UNIQUE(`scholarship_id`,`phone`,`name_key`)
);
--> statement-breakpoint
CREATE TABLE `scholarship_otps` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`phone` varchar(16) NOT NULL,
	`code_hash` char(64) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	`consumed_at` datetime(3),
	`request_ip` varchar(45),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `scholarship_otps_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `scholarship_questions` (
	`scholarship_id` bigint unsigned NOT NULL,
	`question_id` bigint unsigned NOT NULL,
	`sort_order` int NOT NULL,
	`marks` decimal(8,2) NOT NULL,
	`negative` decimal(8,2) NOT NULL,
	CONSTRAINT `scholarship_questions_scholarship_id_question_id_pk` PRIMARY KEY(`scholarship_id`,`question_id`)
);
--> statement-breakpoint
CREATE TABLE `scholarship_slabs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`scholarship_id` bigint unsigned NOT NULL,
	`basis` enum('rank','top_percent','score_percent') NOT NULL,
	`threshold` decimal(10,2) NOT NULL,
	`percent_off` int NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `scholarship_slabs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `scholarship_tests` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(160) NOT NULL,
	`slug` varchar(60) NOT NULL,
	`description` text,
	`mode` enum('online','centre') NOT NULL DEFAULT 'online',
	`status` enum('draft','open','results') NOT NULL DEFAULT 'draft',
	`class_levels` longtext NOT NULL,
	`course_ids` longtext NOT NULL,
	`centre_ids` longtext NOT NULL,
	`test_date` date NOT NULL,
	`start_time` varchar(5) NOT NULL,
	`end_time` varchar(5) NOT NULL,
	`duration_minutes` int NOT NULL,
	`registration_closes` date NOT NULL,
	`fee_paise` bigint NOT NULL DEFAULT 0,
	`instructions` text,
	`max_marks` decimal(8,2) NOT NULL DEFAULT 0,
	`discount_valid_until` date,
	`results_at` datetime(3),
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `scholarship_tests_id` PRIMARY KEY(`id`),
	CONSTRAINT `scholarship_tests_slug_uq` UNIQUE(`slug`)
);
--> statement-breakpoint
ALTER TABLE `scholarship_candidates` ADD CONSTRAINT `scholarship_candidates_scholarship_id_scholarship_tests_id_fk` FOREIGN KEY (`scholarship_id`) REFERENCES `scholarship_tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scholarship_candidates` ADD CONSTRAINT `scholarship_candidates_enquiry_id_enquiries_id_fk` FOREIGN KEY (`enquiry_id`) REFERENCES `enquiries`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scholarship_candidates` ADD CONSTRAINT `scholarship_candidates_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scholarship_candidates` ADD CONSTRAINT `scholarship_candidates_centre_id_centres_id_fk` FOREIGN KEY (`centre_id`) REFERENCES `centres`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scholarship_questions` ADD CONSTRAINT `scholarship_questions_scholarship_id_scholarship_tests_id_fk` FOREIGN KEY (`scholarship_id`) REFERENCES `scholarship_tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scholarship_questions` ADD CONSTRAINT `scholarship_questions_question_id_questions_id_fk` FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scholarship_slabs` ADD CONSTRAINT `scholarship_slabs_scholarship_id_scholarship_tests_id_fk` FOREIGN KEY (`scholarship_id`) REFERENCES `scholarship_tests`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `scholarship_tests` ADD CONSTRAINT `scholarship_tests_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `scholarship_candidates_phone_idx` ON `scholarship_candidates` (`phone`);--> statement-breakpoint
CREATE INDEX `scholarship_candidates_enquiry_idx` ON `scholarship_candidates` (`enquiry_id`);--> statement-breakpoint
CREATE INDEX `scholarship_candidates_order_idx` ON `scholarship_candidates` (`gateway_order_id`);--> statement-breakpoint
CREATE INDEX `scholarship_otps_phone_idx` ON `scholarship_otps` (`phone`,`created_at`);--> statement-breakpoint
CREATE INDEX `scholarship_slabs_test_idx` ON `scholarship_slabs` (`scholarship_id`);
CREATE TABLE `fee_instalments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`student_fee_id` bigint unsigned NOT NULL,
	`seq` int NOT NULL,
	`label` varchar(60) NOT NULL,
	`due_on` date NOT NULL,
	`taxable` bigint NOT NULL,
	`gst` bigint NOT NULL,
	`total` bigint NOT NULL,
	`paid` bigint NOT NULL DEFAULT 0,
	`waived` boolean NOT NULL DEFAULT false,
	CONSTRAINT `fee_instalments_id` PRIMARY KEY(`id`),
	CONSTRAINT `fee_instalments_seq_uq` UNIQUE(`student_fee_id`,`seq`)
);
--> statement-breakpoint
CREATE TABLE `fee_plans` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`name` varchar(120) NOT NULL,
	`course_id` bigint unsigned,
	`description` varchar(500),
	`is_active` boolean NOT NULL DEFAULT true,
	`instalments` longtext NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `fee_plans_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `payment_allocations` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`payment_id` bigint unsigned NOT NULL,
	`instalment_id` bigint unsigned NOT NULL,
	`amount` bigint NOT NULL,
	CONSTRAINT `payment_allocations_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`student_fee_id` bigint unsigned NOT NULL,
	`amount` bigint NOT NULL,
	`mode` enum('cash','upi','card','cheque','bank_transfer','online') NOT NULL,
	`reference` varchar(80),
	`notes` varchar(300),
	`received_on` date NOT NULL,
	`status` enum('pending','success','failed','void') NOT NULL,
	`void_reason` varchar(200),
	`received_by` bigint unsigned,
	`gateway_order_id` varchar(64),
	`gateway_payment_id` varchar(64),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `payments_order_uq` UNIQUE(`gateway_order_id`)
);
--> statement-breakpoint
CREATE TABLE `receipts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`receipt_no` varchar(40) NOT NULL,
	`payment_id` bigint unsigned NOT NULL,
	`issued_on` date NOT NULL,
	`taxable` bigint NOT NULL,
	`cgst` bigint NOT NULL,
	`sgst` bigint NOT NULL,
	`igst` bigint NOT NULL,
	`total` bigint NOT NULL,
	`snapshot` longtext NOT NULL,
	`cancelled_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `receipts_id` PRIMARY KEY(`id`),
	CONSTRAINT `receipts_no_uq` UNIQUE(`receipt_no`),
	CONSTRAINT `receipts_payment_uq` UNIQUE(`payment_id`)
);
--> statement-breakpoint
CREATE TABLE `refunds` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`payment_id` bigint unsigned NOT NULL,
	`amount` bigint NOT NULL,
	`reason` varchar(300) NOT NULL,
	`status` enum('requested','approved','rejected') NOT NULL DEFAULT 'requested',
	`credit_note_no` varchar(40),
	`requested_by` bigint unsigned,
	`decided_by` bigint unsigned,
	`decided_at` datetime(3),
	`mode` enum('cash','upi','card','cheque','bank_transfer','online'),
	`reference` varchar(80),
	`note` text,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `refunds_id` PRIMARY KEY(`id`),
	CONSTRAINT `refunds_cn_uq` UNIQUE(`credit_note_no`)
);
--> statement-breakpoint
CREATE TABLE `student_fees` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`student_id` bigint unsigned NOT NULL,
	`plan_id` bigint unsigned,
	`title` varchar(120) NOT NULL,
	`gross` bigint NOT NULL,
	`discount` bigint NOT NULL DEFAULT 0,
	`discount_reason` varchar(200),
	`gst_rate` decimal(5,2) NOT NULL,
	`inter_state` boolean NOT NULL DEFAULT false,
	`status` enum('active','cancelled') NOT NULL DEFAULT 'active',
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `student_fees_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `fee_instalments` ADD CONSTRAINT `fee_instalments_student_fee_id_student_fees_id_fk` FOREIGN KEY (`student_fee_id`) REFERENCES `student_fees`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `fee_plans` ADD CONSTRAINT `fee_plans_course_id_courses_id_fk` FOREIGN KEY (`course_id`) REFERENCES `courses`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payment_allocations` ADD CONSTRAINT `payment_allocations_instalment_id_fee_instalments_id_fk` FOREIGN KEY (`instalment_id`) REFERENCES `fee_instalments`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_student_fee_id_student_fees_id_fk` FOREIGN KEY (`student_fee_id`) REFERENCES `student_fees`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_received_by_users_id_fk` FOREIGN KEY (`received_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `receipts` ADD CONSTRAINT `receipts_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_requested_by_users_id_fk` FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_decided_by_users_id_fk` FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `student_fees` ADD CONSTRAINT `student_fees_student_id_students_id_fk` FOREIGN KEY (`student_id`) REFERENCES `students`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `student_fees` ADD CONSTRAINT `student_fees_plan_id_fee_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `fee_plans`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `student_fees` ADD CONSTRAINT `student_fees_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `fee_instalments_due_idx` ON `fee_instalments` (`due_on`);--> statement-breakpoint
CREATE INDEX `payment_allocations_payment_idx` ON `payment_allocations` (`payment_id`);--> statement-breakpoint
CREATE INDEX `payments_student_idx` ON `payments` (`student_id`);--> statement-breakpoint
CREATE INDEX `payments_received_idx` ON `payments` (`received_on`);--> statement-breakpoint
CREATE INDEX `receipts_issued_idx` ON `receipts` (`issued_on`);--> statement-breakpoint
CREATE INDEX `refunds_payment_idx` ON `refunds` (`payment_id`);--> statement-breakpoint
CREATE INDEX `student_fees_student_idx` ON `student_fees` (`student_id`);
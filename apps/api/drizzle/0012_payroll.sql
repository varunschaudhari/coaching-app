CREATE TABLE `pay_advances` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`teacher_id` bigint unsigned NOT NULL,
	`amount` bigint NOT NULL,
	`given_on` date NOT NULL,
	`recover_per_month` bigint,
	`recovered` bigint NOT NULL DEFAULT 0,
	`note` varchar(255),
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `pay_advances_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `pay_rules` (
	`teacher_id` bigint unsigned NOT NULL,
	`type` enum('fixed','per_lecture','per_hour','fixed_plus_lecture') NOT NULL,
	`monthly` bigint NOT NULL DEFAULT 0,
	`offline_rate` bigint NOT NULL DEFAULT 0,
	`online_rate` bigint NOT NULL DEFAULT 0,
	`tds_percent` decimal(5,2) NOT NULL DEFAULT 10,
	`notes` varchar(500),
	`updated_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `pay_rules_teacher_id` PRIMARY KEY(`teacher_id`)
);
--> statement-breakpoint
CREATE TABLE `payroll_runs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`month` char(7) NOT NULL,
	`status` enum('draft','approved','paid') NOT NULL DEFAULT 'draft',
	`approved_by` bigint unsigned,
	`approved_at` datetime(3),
	`paid_on` date,
	`created_by` bigint unsigned,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `payroll_runs_id` PRIMARY KEY(`id`),
	CONSTRAINT `payroll_runs_month_uq` UNIQUE(`month`)
);
--> statement-breakpoint
CREATE TABLE `payslip_recoveries` (
	`payslip_id` bigint unsigned NOT NULL,
	`advance_id` bigint unsigned NOT NULL,
	`amount` bigint NOT NULL,
	CONSTRAINT `payslip_recoveries_payslip_id_advance_id_pk` PRIMARY KEY(`payslip_id`,`advance_id`)
);
--> statement-breakpoint
CREATE TABLE `payslips` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`run_id` bigint unsigned NOT NULL,
	`teacher_id` bigint unsigned NOT NULL,
	`pay_type` enum('fixed','per_lecture','per_hour','fixed_plus_lecture') NOT NULL,
	`monthly` bigint NOT NULL,
	`offline_rate` bigint NOT NULL,
	`online_rate` bigint NOT NULL,
	`tds_percent` decimal(5,2) NOT NULL,
	`offline_lectures` int NOT NULL DEFAULT 0,
	`online_lectures` int NOT NULL DEFAULT 0,
	`offline_minutes` int NOT NULL DEFAULT 0,
	`online_minutes` int NOT NULL DEFAULT 0,
	`substitute_lectures` int NOT NULL DEFAULT 0,
	`cancelled_lectures` int NOT NULL DEFAULT 0,
	`unmarked_lectures` int NOT NULL DEFAULT 0,
	`adjustments` longtext NOT NULL,
	`lines` longtext NOT NULL,
	`gross` bigint NOT NULL,
	`taxable` bigint NOT NULL,
	`tds` bigint NOT NULL,
	`advance_override` bigint,
	`advance_recovery` bigint NOT NULL DEFAULT 0,
	`net` bigint NOT NULL,
	`note` varchar(500),
	`payment_mode` varchar(20),
	`reference` varchar(80),
	`paid_on` date,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `payslips_id` PRIMARY KEY(`id`),
	CONSTRAINT `payslips_run_teacher_uq` UNIQUE(`run_id`,`teacher_id`)
);
--> statement-breakpoint
ALTER TABLE `pay_advances` ADD CONSTRAINT `pay_advances_teacher_id_users_id_fk` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pay_advances` ADD CONSTRAINT `pay_advances_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pay_rules` ADD CONSTRAINT `pay_rules_teacher_id_users_id_fk` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pay_rules` ADD CONSTRAINT `pay_rules_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payroll_runs` ADD CONSTRAINT `payroll_runs_approved_by_users_id_fk` FOREIGN KEY (`approved_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payroll_runs` ADD CONSTRAINT `payroll_runs_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payslip_recoveries` ADD CONSTRAINT `payslip_recoveries_payslip_id_payslips_id_fk` FOREIGN KEY (`payslip_id`) REFERENCES `payslips`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payslip_recoveries` ADD CONSTRAINT `payslip_recoveries_advance_id_pay_advances_id_fk` FOREIGN KEY (`advance_id`) REFERENCES `pay_advances`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_run_id_payroll_runs_id_fk` FOREIGN KEY (`run_id`) REFERENCES `payroll_runs`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payslips` ADD CONSTRAINT `payslips_teacher_id_users_id_fk` FOREIGN KEY (`teacher_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `pay_advances_teacher_idx` ON `pay_advances` (`teacher_id`,`given_on`);--> statement-breakpoint
CREATE INDEX `payslips_teacher_idx` ON `payslips` (`teacher_id`);
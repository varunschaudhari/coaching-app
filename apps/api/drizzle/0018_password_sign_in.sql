CREATE TABLE `login_attempts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`scope` varchar(16) NOT NULL,
	`phone` varchar(16) NOT NULL,
	`ip` varchar(45),
	`success` boolean NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `login_attempts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `users` ADD `must_change_password` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `password_changed_at` datetime(3);--> statement-breakpoint
ALTER TABLE `users` ADD `last_login_at` datetime(3);--> statement-breakpoint
ALTER TABLE `scholarship_candidates` ADD `access_code_hash` varchar(255);--> statement-breakpoint
CREATE INDEX `login_attempts_phone_idx` ON `login_attempts` (`scope`,`phone`,`created_at`);--> statement-breakpoint
CREATE INDEX `login_attempts_ip_idx` ON `login_attempts` (`scope`,`ip`,`created_at`);--> statement-breakpoint
-- Only the super admin adds accounts now. Other roles keep everything else they had.
DELETE FROM `role_permissions` WHERE `permission` IN ('users.manage', 'staff.manage') AND `role` <> 'super_admin';

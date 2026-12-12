CREATE TABLE `user_preferences` (
	`user_id` bigint unsigned NOT NULL,
	`locale` varchar(5) NOT NULL DEFAULT 'en',
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `user_preferences_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
ALTER TABLE `notification_logs` ADD `locale` varchar(5);--> statement-breakpoint
ALTER TABLE `user_preferences` ADD CONSTRAINT `user_preferences_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;
CREATE TABLE `user_centres` (
	`user_id` bigint unsigned NOT NULL,
	`centre_id` bigint unsigned NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `user_centres_user_id_centre_id_pk` PRIMARY KEY(`user_id`,`centre_id`)
);
--> statement-breakpoint
ALTER TABLE `user_centres` ADD CONSTRAINT `user_centres_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `user_centres` ADD CONSTRAINT `user_centres_centre_id_centres_id_fk` FOREIGN KEY (`centre_id`) REFERENCES `centres`(`id`) ON DELETE cascade ON UPDATE no action;
CREATE TABLE `party_messages` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`room_id` text NOT NULL,
	`sender_id` text NOT NULL,
	`recipient_id` text NOT NULL,
	`message_id` text NOT NULL,
	`attempt` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`room_id`) REFERENCES `party_rooms`(`room_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `party_messages_recipient_idx` ON `party_messages` (`room_id`,`recipient_id`,`seq`);--> statement-breakpoint
CREATE INDEX `party_messages_created_idx` ON `party_messages` (`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `party_messages_identity_idx` ON `party_messages` (`room_id`,`sender_id`,`message_id`);--> statement-breakpoint
CREATE TABLE `party_rooms` (
	`room_id` text PRIMARY KEY NOT NULL,
	`invite_hash` text NOT NULL,
	`data` text NOT NULL,
	`version` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `party_rooms_invite_hash_unique` ON `party_rooms` (`invite_hash`);--> statement-breakpoint
CREATE INDEX `party_rooms_expires_at_idx` ON `party_rooms` (`expires_at`);
CREATE TABLE `whatsapp_bot_sesiones` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`colmado_id` integer NOT NULL,
	`conversacion_id` integer NOT NULL,
	`cliente_whatsapp` text NOT NULL,
	`datos` text DEFAULT '{}' NOT NULL,
	`fecha_creacion` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`fecha_ultima_actividad` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`colmado_id`) REFERENCES `colmados`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`conversacion_id`) REFERENCES `whatsapp_conversaciones`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_bot_sesiones_conversacion_id_unique` ON `whatsapp_bot_sesiones` (`conversacion_id`);--> statement-breakpoint
CREATE INDEX `whatsapp_bot_sesiones_colmado_idx` ON `whatsapp_bot_sesiones` (`colmado_id`);
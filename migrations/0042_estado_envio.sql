ALTER TABLE `whatsapp_mensajes` ADD `meta_id` text;--> statement-breakpoint
ALTER TABLE `whatsapp_mensajes` ADD `estado_envio` text;--> statement-breakpoint
ALTER TABLE `whatsapp_mensajes` ADD `error_envio` text;--> statement-breakpoint
CREATE INDEX `wa_msg_meta_id_idx` ON `whatsapp_mensajes` (`meta_id`);
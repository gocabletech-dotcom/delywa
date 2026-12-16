ALTER TABLE `colmados` ADD `cobrar_impuestos` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `colmados` ADD `itbis_modo` text DEFAULT 'general' NOT NULL;--> statement-breakpoint
ALTER TABLE `colmados` ADD `propina_modo` text DEFAULT 'segun_tipo' NOT NULL;--> statement-breakpoint
ALTER TABLE `pedidos` ADD `itbis_monto` numeric DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE `pedidos` ADD `propina_monto` numeric DEFAULT '0' NOT NULL;
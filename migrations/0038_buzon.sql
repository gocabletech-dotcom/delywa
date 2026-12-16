CREATE TABLE `buzon_cuentas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`direccion` text NOT NULL,
	`nombre` text NOT NULL,
	`activa` integer DEFAULT true NOT NULL,
	`copia` text,
	`creado_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `buzon_cuentas_direccion_unique` ON `buzon_cuentas` (`direccion`);--> statement-breakpoint
CREATE TABLE `buzon_mensajes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`cuenta_id` integer NOT NULL,
	`carpeta` text DEFAULT 'entrada' NOT NULL,
	`hilo` text NOT NULL,
	`message_id` text,
	`de` text DEFAULT '' NOT NULL,
	`de_nombre` text,
	`para` text DEFAULT '' NOT NULL,
	`asunto` text DEFAULT '' NOT NULL,
	`texto` text DEFAULT '' NOT NULL,
	`resumen` text DEFAULT '' NOT NULL,
	`leido` integer DEFAULT false NOT NULL,
	`papelera_at` integer,
	`fecha` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `buzon_mensajes_cuenta_idx` ON `buzon_mensajes` (`cuenta_id`,`carpeta`,`fecha`);--> statement-breakpoint
CREATE INDEX `buzon_mensajes_msgid_idx` ON `buzon_mensajes` (`message_id`);
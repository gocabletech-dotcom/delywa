CREATE TABLE `solicitudes_privacidad` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`caso` text NOT NULL,
	`tipo` text NOT NULL,
	`nombre` text NOT NULL,
	`correo` text NOT NULL,
	`telefono` text,
	`negocio` text,
	`detalle` text,
	`estado` text DEFAULT 'nueva' NOT NULL,
	`nota` text,
	`atendida_at` integer,
	`fecha` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `solicitudes_privacidad_caso_unique` ON `solicitudes_privacidad` (`caso`);--> statement-breakpoint
CREATE INDEX `solicitudes_privacidad_estado_idx` ON `solicitudes_privacidad` (`estado`);--> statement-breakpoint
CREATE INDEX `solicitudes_privacidad_fecha_idx` ON `solicitudes_privacidad` (`fecha`);
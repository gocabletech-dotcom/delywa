CREATE TABLE `voz_ajustes` (
	`colmado_id` integer PRIMARY KEY NOT NULL,
	`aprender` integer DEFAULT true NOT NULL,
	`jerga` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `voz_estadisticas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`colmado_id` integer NOT NULL,
	`dia` text NOT NULL,
	`entendidas` integer DEFAULT 0 NOT NULL,
	`no_entendidas` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `voz_estadisticas_dia_idx` ON `voz_estadisticas` (`colmado_id`,`dia`);--> statement-breakpoint
CREATE TABLE `voz_frases` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`colmado_id` integer NOT NULL,
	`frase` text NOT NULL,
	`veces` integer DEFAULT 1 NOT NULL,
	`ultima_vez` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `voz_frases_frase_idx` ON `voz_frases` (`colmado_id`,`frase`);
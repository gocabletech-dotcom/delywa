CREATE TABLE `ia_consumo_negocio` (
	`dia` text NOT NULL,
	`colmado_id` integer NOT NULL,
	`neuronas` real DEFAULT 0 NOT NULL,
	PRIMARY KEY(`dia`, `colmado_id`)
);

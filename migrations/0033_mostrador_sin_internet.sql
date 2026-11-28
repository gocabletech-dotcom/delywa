ALTER TABLE `pedidos` ADD `id_local` text;--> statement-breakpoint
CREATE UNIQUE INDEX `pedidos_colmado_id_local_uq` ON `pedidos` (`colmado_id`,`id_local`);
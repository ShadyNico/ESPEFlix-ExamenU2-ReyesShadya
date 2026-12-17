-- =====================================================================
-- Migración 002 - Eliminación lógica (soft delete) y restricciones
-- Proyecto : ESPEFlix
--
-- Decisión de diseño sobre los tipos de eliminación:
--   * Eliminación física (DELETE) de movie / season rompería la FK de
--     view_summary (o, con ON DELETE CASCADE, borraría el historial de
--     estadísticas de visualización, que es información de negocio).
--   * ON DELETE SET NULL dejaría filas de view_summary huérfanas sin
--     contenido asociado.
--   * Se opta por ELIMINACIÓN LÓGICA: el registro se marca con
--     deleted_date / deleted_by, deja de mostrarse en la aplicación y
--     conserva la integridad referencial y el historial.
--   * Al eliminar una serie se eliminan lógicamente sus temporadas en la
--     MISMA transacción (cascada lógica controlada por la aplicación).
-- Las FK originales quedan como RESTRICT (comportamiento por defecto), de
-- modo que un DELETE físico accidental sigue siendo rechazado por el motor.
-- Idempotente.
-- =====================================================================

ALTER TABLE movie   ADD COLUMN IF NOT EXISTS deleted_date timestamptz;
ALTER TABLE movie   ADD COLUMN IF NOT EXISTS deleted_by   varchar(255);
ALTER TABLE tv_show ADD COLUMN IF NOT EXISTS deleted_date timestamptz;
ALTER TABLE tv_show ADD COLUMN IF NOT EXISTS deleted_by   varchar(255);
ALTER TABLE season  ADD COLUMN IF NOT EXISTS deleted_date timestamptz;
ALTER TABLE season  ADD COLUMN IF NOT EXISTS deleted_by   varchar(255);

-- El título único de tv_show debe aplicarse solo a series activas; de lo
-- contrario una serie eliminada lógicamente bloquearía volver a registrarla.
ALTER TABLE tv_show DROP CONSTRAINT IF EXISTS idx_tv_show_title;
CREATE UNIQUE INDEX IF NOT EXISTS ux_tv_show_title_activo
    ON tv_show (title) WHERE deleted_date IS NULL;

-- Nota: NetflixDB original ya contiene series con números de temporada
-- repetidos (datos de origen), por lo que un índice único (tv_show_id,
-- season_number) no puede crearse sin alterar datos. La regla "no repetir el
-- número de temporada" se valida en la capa de servicios para los registros
-- nuevos o modificados (HTTP 409 Conflict).

-- Reglas de dominio a nivel de motor (defensa en profundidad)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_movie_runtime_pos') THEN
    ALTER TABLE movie  ADD CONSTRAINT ck_movie_runtime_pos  CHECK (runtime IS NULL OR runtime >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_season_runtime_pos') THEN
    ALTER TABLE season ADD CONSTRAINT ck_season_runtime_pos CHECK (runtime IS NULL OR runtime >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_season_number_pos') THEN
    ALTER TABLE season ADD CONSTRAINT ck_season_number_pos  CHECK (season_number IS NULL OR season_number >= 0); -- 0 = especiales
  END IF;
END $$;

-- Índices de apoyo para búsqueda por título y filtros de activos
CREATE INDEX IF NOT EXISTS idx_movie_activo   ON movie   (id) WHERE deleted_date IS NULL;
CREATE INDEX IF NOT EXISTS idx_tv_show_activo ON tv_show (id) WHERE deleted_date IS NULL;
CREATE INDEX IF NOT EXISTS idx_view_summary_movie  ON view_summary (movie_id);
CREATE INDEX IF NOT EXISTS idx_view_summary_season ON view_summary (season_id);

-- =====================================================================
-- Migración 003 - Sesiones de inicio de sesión (express-session + connect-pg-simple)
-- La sesión solo guarda el perfil verificado tras el login con Auth0; el navegador
-- recibe una cookie HttpOnly con el id de sesión, nunca los tokens del proveedor.
-- Idempotente.
-- =====================================================================
CREATE TABLE IF NOT EXISTS app_session (
    sid    varchar      NOT NULL PRIMARY KEY,
    sess   json         NOT NULL,
    expire timestamp(6) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_session_expire ON app_session (expire);

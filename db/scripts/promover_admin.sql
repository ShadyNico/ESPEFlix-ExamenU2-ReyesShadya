-- Arranque del primer administrador (solo se ejecuta una vez, por el responsable del sistema).
-- Todo usuario nuevo de Auth0 entra como VIEWER (mínimo privilegio). Después, un ADMIN puede
-- cambiar roles desde Administración > Usuarios y roles.
-- Uso:
--   docker exec -i espeflix-postgres psql -U espeflix -d netflixdb -v email="'correo@dominio'" < db/scripts/promover_admin.sql
UPDATE app_user SET role_code = 'ADMIN' WHERE lower(email) = lower(:email);
SELECT id, email, provider, role_code FROM app_user ORDER BY id;

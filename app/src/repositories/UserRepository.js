/** Usuarios federados, roles y permisos (tablas agregadas por la migración 001). */
export class UserRepository {
  constructor(pool) {
    this.pool = pool;
  }

  /**
   * Aprovisionamiento "just in time": crea el usuario en su primer inicio de sesión o
   * actualiza sus datos de perfil. El rol NO se toma del proveedor: lo decide la aplicación.
   */
  async upsertFromLogin({ sub, email, name, picture, provider, initialRole }) {
    const { rows } = await this.pool.query(
      `INSERT INTO app_user (auth_sub, email, name, picture, provider, role_code, last_login)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (auth_sub) DO UPDATE
          SET email = EXCLUDED.email, name = EXCLUDED.name, picture = EXCLUDED.picture, last_login = now()
       RETURNING id, auth_sub, email, name, picture, provider, role_code, active`,
      [sub, email, name, picture, provider, initialRole],
    );
    return rows[0];
  }

  async findBySub(sub) {
    const { rows } = await this.pool.query(
      `SELECT u.id, u.auth_sub, u.email, u.name, u.picture, u.provider, u.role_code, u.active,
              COALESCE(array_agg(rp.permission_code ORDER BY rp.permission_code)
                       FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS permissions
         FROM app_user u LEFT JOIN role_permission rp ON rp.role_code = u.role_code
        WHERE u.auth_sub = $1
        GROUP BY u.id`,
      [sub],
    );
    return rows[0] ?? null;
  }

  async list() {
    const { rows } = await this.pool.query(
      `SELECT id, auth_sub, email, name, provider, role_code, active, created_date, last_login
         FROM app_user ORDER BY id`,
    );
    return rows;
  }

  async updateRole(id, roleCode, db = this.pool) {
    const { rows } = await db.query(
      `UPDATE app_user SET role_code = $2 WHERE id = $1
       RETURNING id, auth_sub, email, name, provider, role_code, active`,
      [id, roleCode],
    );
    return rows[0] ?? null;
  }

  async roles() {
    const { rows } = await this.pool.query(
      `SELECT r.code, r.name, r.description,
              COALESCE(array_agg(rp.permission_code ORDER BY rp.permission_code)
                       FILTER (WHERE rp.permission_code IS NOT NULL), '{}') AS permissions
         FROM app_role r LEFT JOIN role_permission rp ON rp.role_code = r.code
        GROUP BY r.code ORDER BY r.code`,
    );
    return rows;
  }
}

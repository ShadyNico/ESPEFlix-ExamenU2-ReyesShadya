/** Bitácora de auditoría persistida en PostgreSQL (tabla audit_log). */
export class AuditRepository {
  constructor(pool) {
    this.pool = pool;
  }

  /** Se invoca con el cliente de la transacción: la auditoría se confirma o revierte junto al cambio. */
  async insert(db, { requestId, actorSub, action, entity, entityId, details }) {
    await db.query(
      `INSERT INTO audit_log (request_id, actor_sub, action, entity, entity_id, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [requestId ?? null, actorSub ?? null, action, entity, entityId ?? null, details ? JSON.stringify(details) : null],
    );
  }

  async recent(limit = 50) {
    const { rows } = await this.pool.query(
      `SELECT id, occurred_at, request_id, actor_sub, action, entity, entity_id, details
         FROM audit_log ORDER BY id DESC LIMIT $1`,
      [limit],
    );
    return rows;
  }
}

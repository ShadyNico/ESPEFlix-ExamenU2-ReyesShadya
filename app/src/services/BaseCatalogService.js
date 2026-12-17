import { requestContext } from '../infrastructure/requestContext.js';
import { fromPgError } from '../domain/errors.js';

/**
 * Comportamiento común de los servicios de escritura del catálogo:
 *   - ejecutar el trabajo dentro de una transacción (TransactionRunner)
 *   - registrar la auditoría en la MISMA transacción
 *   - traducir errores de PostgreSQL a errores de dominio (409/400)
 *   - publicar el evento de dominio solo después del COMMIT (Observer)
 * Las dependencias se inyectan por constructor (Inversión de Dependencias).
 */
export class BaseCatalogService {
  constructor({ tx, audit, events }) {
    this.tx = tx;
    this.audit = audit;
    this.events = events;
  }

  get actor() {
    return requestContext.get()?.user?.sub ?? 'system';
  }

  get requestId() {
    return requestContext.get()?.requestId;
  }

  /**
   * @param operation nombre lógico de la operación (aparece en los logs de tx)
   * @param work      función (client) => resultado, ejecutada en la transacción
   */
  async transactional(operation, work) {
    try {
      return await this.tx.run(operation, work);
    } catch (err) {
      throw fromPgError(err);
    }
  }

  async writeAudit(client, action, entity, entityId, details) {
    await this.audit.insert(client, {
      requestId: this.requestId,
      actorSub: this.actor,
      action,
      entity,
      entityId,
      details,
    });
  }

  emit(type, entity, entityId, changes) {
    this.events.publish(type, { entity, entityId, changes, actor: this.actor });
  }
}

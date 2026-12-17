import { categoryLogger } from '../infrastructure/logger.js';

/**
 * Observador 1: registra cada creación, modificación y eliminación como log estructurado
 * (category=crud) que llega a Loki. Los servicios no dependen del logger para esto.
 */
export class CatalogLogObserver {
  #log = categoryLogger('crud');

  update(event) {
    const action = event.type.split('.')[1]; // created | updated | deleted
    this.#log.info(
      {
        event: `crud.${action}`,
        operation: `${event.entity}.${action}`,
        entity: event.entity,
        entityId: event.entityId,
        result: 'OK',
        changes: event.changes,
      },
      `${event.entity} ${event.entityId} ${action}`,
    );
  }
}

/**
 * Observador 2: invalida la caché de estadísticas/destacados (consultas costosas sobre
 * view_summary) cuando cambia el catálogo, para que la portada refleje los cambios
 * sin que los servicios de escritura conozcan la existencia de la caché.
 */
export class StatsCacheObserver {
  #log = categoryLogger('app');

  constructor(cache) {
    this.cache = cache;
  }

  update(event) {
    const removed = this.cache.clear();
    this.#log.debug({ event: 'cache.invalidated', reason: event.type, removed }, 'Caché de estadísticas invalidada');
  }
}

import { categoryLogger } from '../infrastructure/logger.js';

const log = categoryLogger('app');

/**
 * Patrón OBSERVER (sujeto).
 * Los servicios publican eventos de dominio ("catalog.created", ...) DESPUÉS del COMMIT
 * sin conocer quién reacciona. Los observadores se suscriben en la raíz de composición.
 * Un fallo en un observador se registra pero no revierte ni interrumpe la operación ya
 * confirmada (los observadores son efectos secundarios, no parte de la transacción).
 */
export class EventBus {
  #observers = new Map();

  subscribe(eventType, observer) {
    if (typeof observer?.update !== 'function') throw new TypeError('El observador debe implementar update(event)');
    const list = this.#observers.get(eventType) ?? [];
    list.push(observer);
    this.#observers.set(eventType, list);
    return () => this.#observers.set(eventType, list.filter((o) => o !== observer));
  }

  publish(eventType, payload) {
    const event = { type: eventType, occurredAt: new Date().toISOString(), ...payload };
    const observers = [...(this.#observers.get(eventType) ?? []), ...(this.#observers.get('*') ?? [])];
    for (const observer of observers) {
      try {
        observer.update(event);
      } catch (err) {
        log.error({ event: 'observer.error', observer: observer.constructor.name, err: err.message }, 'Fallo en observador');
      }
    }
  }
}

/** Tipos de evento publicados por los servicios del catálogo. */
export const CatalogEvents = Object.freeze({
  CREATED: 'catalog.created',
  UPDATED: 'catalog.updated',
  DELETED: 'catalog.deleted',
});

import pg from 'pg';
import { config } from '../config.js';
import { categoryLogger } from './logger.js';

// node-pg devuelve BIGINT (int8) como texto; los id de NetflixDB caben en un Number seguro.
pg.types.setTypeParser(20, (v) => Number(v));
// DATE se devuelve como texto AAAA-MM-DD (sin conversión de zona horaria).
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({ ...config.db, max: 10, idleTimeoutMillis: 30_000, application_name: 'espeflix-api' });

const log = categoryLogger('tx');

/**
 * Ejecutor de transacciones (Unidad de Trabajo).
 * Garantiza BEGIN -> trabajo -> COMMIT, o ROLLBACK ante cualquier excepción, sobre UNA
 * misma conexión. Los repositorios reciben el cliente transaccional, por lo que todas
 * las sentencias forman una unidad atómica (Atomicidad) y aislada (Aislamiento).
 */
export class TransactionRunner {
  constructor(dbPool) {
    this.pool = dbPool;
  }

  async run(operation, work, { isolation = 'READ COMMITTED' } = {}) {
    const client = await this.pool.connect();
    const started = performance.now();
    try {
      await client.query(`BEGIN ISOLATION LEVEL ${isolation}`);
      log.info({ event: 'tx.begin', operation, isolation }, `BEGIN ${operation}`);
      const result = await work(client);
      await client.query('COMMIT');
      log.info(
        { event: 'tx.commit', operation, result: 'COMMIT', durationMs: Math.round(performance.now() - started) },
        `COMMIT ${operation}`,
      );
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      log.warn(
        {
          event: 'tx.rollback',
          operation,
          result: 'ROLLBACK',
          reason: err.message,
          pgCode: err.code,
          durationMs: Math.round(performance.now() - started),
        },
        `ROLLBACK ${operation}: ${err.message}`,
      );
      throw err;
    } finally {
      client.release();
    }
  }
}

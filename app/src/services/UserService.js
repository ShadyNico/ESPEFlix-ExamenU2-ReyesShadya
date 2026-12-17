import { NotFoundError, ValidationError, ConflictError } from '../domain/errors.js';
import { parseId } from '../domain/validators.js';
import { requestContext } from '../infrastructure/requestContext.js';
import { categoryLogger } from '../infrastructure/logger.js';

const log = categoryLogger('security');

/** Administración de usuarios y roles (solo ADMIN, controlado por el Proxy). */
export class UserService {
  constructor({ users, audit, tx }) {
    this.users = users;
    this.audit = audit;
    this.tx = tx;
  }

  list() {
    return this.users.list();
  }

  roles() {
    return this.users.roles();
  }

  async changeRole(rawId, input) {
    const id = parseId(rawId);
    const role = String(input?.role ?? '').toUpperCase();
    if (!['VIEWER', 'ADMIN'].includes(role)) throw new ValidationError('Rol inválido: use VIEWER o ADMIN');
    const ctx = requestContext.get();
    const updated = await this.tx.run('app_user.change_role', async (db) => {
      const u = await this.users.updateRole(id, role, db);
      if (!u) throw new NotFoundError('Usuario', id);
      if (u.auth_sub === ctx?.user?.sub && role !== 'ADMIN') {
        throw new ConflictError('Un administrador no puede quitarse su propio rol');
      }
      await this.audit.insert(db, {
        requestId: ctx?.requestId,
        actorSub: ctx?.user?.sub,
        action: 'CHANGE_ROLE',
        entity: 'app_user',
        entityId: id,
        details: { role },
      });
      return u;
    });
    log.info({ event: 'security.role_changed', operation: 'app_user.change_role', targetUser: id, role, result: 'OK' }, 'Rol actualizado');
    return updated;
  }

  recentAudit() {
    return this.audit.recent(100);
  }
}

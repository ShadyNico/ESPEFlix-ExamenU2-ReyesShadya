// Jerarquía de excepciones de dominio. Cada clase conoce su código HTTP, de modo que
// los servicios lanzan errores semánticos y el manejador global decide la respuesta.

export class AppError extends Error {
  constructor(message, { status = 500, code = 'INTERNAL_ERROR', details, cause } = {}) {
    super(message, { cause });
    this.name = this.constructor.name;
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** 400 - datos de entrada inválidos */
export class ValidationError extends AppError {
  constructor(message, details) {
    super(message, { status: 400, code: 'VALIDATION_ERROR', details });
  }
}

/** 401 - no se sabe quién llama (sin token, token inválido o caducado) */
export class AuthenticationError extends AppError {
  constructor(message, reason = 'invalid_token') {
    super(message, { status: 401, code: 'UNAUTHENTICATED', details: { reason } });
    this.reason = reason;
  }
}

/** 403 - se sabe quién llama, pero no tiene el permiso */
export class AuthorizationError extends AppError {
  constructor(message, requiredPermission) {
    super(message, { status: 403, code: 'FORBIDDEN', details: { requiredPermission } });
    this.requiredPermission = requiredPermission;
  }
}

/** 404 - recurso inexistente (o eliminado lógicamente) */
export class NotFoundError extends AppError {
  constructor(entity, id) {
    super(`${entity} con id ${id} no existe`, { status: 404, code: 'NOT_FOUND', details: { entity, id } });
  }
}

/** 409 - conflicto con el estado de los datos (duplicados, reglas de integridad) */
export class ConflictError extends AppError {
  constructor(message, details) {
    super(message, { status: 409, code: 'CONFLICT', details });
  }
}

/**
 * Traduce errores de PostgreSQL a errores de dominio. Así el cliente recibe 409/400
 * en lugar de un 500 genérico y nunca ve el mensaje interno del motor.
 */
export function fromPgError(err) {
  if (!err || typeof err.code !== 'string') return err;
  switch (err.code) {
    case '23505': // unique_violation
      return new ConflictError('Ya existe un registro con ese valor único', { constraint: err.constraint });
    case '23503': // foreign_key_violation
      return new ConflictError('La operación viola la integridad referencial', { constraint: err.constraint });
    case '23514': // check_violation
      return new ValidationError('Un valor no cumple las restricciones del dominio', { constraint: err.constraint });
    case '23502': // not_null_violation
      return new ValidationError(`El campo ${err.column} es obligatorio`, { column: err.column });
    case '22001': // string_data_right_truncation
      return new ValidationError('Un texto excede la longitud máxima permitida');
    case '22P02': // invalid_text_representation
    case '22007': // invalid_datetime_format
    case '22008':
      return new ValidationError('Formato de dato inválido');
    default:
      return err;
  }
}

import { ValidationError } from './errors.js';

// Validaciones de entrada de los tres CRUD. Devuelven un objeto "limpio" con solo los
// campos permitidos (lista blanca) y lanzan ValidationError (400) con el detalle por campo.

const LOCALE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,4})?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

class FieldChecker {
  constructor(input, partial) {
    this.input = input && typeof input === 'object' ? input : {};
    this.partial = partial;
    this.errors = {};
    this.out = {};
  }

  has(f) {
    return Object.prototype.hasOwnProperty.call(this.input, f) && this.input[f] !== undefined;
  }

  text(f, { required = false, max = 255 } = {}) {
    if (!this.has(f)) {
      if (required && !this.partial) this.errors[f] = 'es obligatorio';
      return this;
    }
    const v = this.input[f];
    if (v === null || v === '') {
      if (required) this.errors[f] = 'es obligatorio';
      else this.out[f] = null;
      return this;
    }
    if (typeof v !== 'string') this.errors[f] = 'debe ser texto';
    else if (v.trim().length === 0 && required) this.errors[f] = 'es obligatorio';
    else if (v.trim().length > max) this.errors[f] = `máximo ${max} caracteres`;
    else this.out[f] = v.trim();
    return this;
  }

  int(f, { required = false, min = 0, max = 2_147_483_647 } = {}) {
    if (!this.has(f)) {
      if (required && !this.partial) this.errors[f] = 'es obligatorio';
      return this;
    }
    const v = this.input[f];
    if (v === null || v === '') {
      if (required) this.errors[f] = 'es obligatorio';
      else this.out[f] = null;
      return this;
    }
    const n = Number(v);
    if (!Number.isInteger(n)) this.errors[f] = 'debe ser un número entero';
    else if (n < min || n > max) this.errors[f] = `debe estar entre ${min} y ${max}`;
    else this.out[f] = n;
    return this;
  }

  date(f) {
    if (!this.has(f)) return this;
    const v = this.input[f];
    if (v === null || v === '') {
      this.out[f] = null;
      return this;
    }
    if (typeof v !== 'string' || !DATE.test(v) || Number.isNaN(Date.parse(v))) this.errors[f] = 'formato AAAA-MM-DD';
    else if (Date.parse(v) > Date.now() + 5 * 365 * 86_400_000) this.errors[f] = 'fecha fuera de rango';
    else this.out[f] = v;
    return this;
  }

  bool(f) {
    if (!this.has(f)) return this;
    const v = this.input[f];
    if (v === null) this.out[f] = null;
    else if (typeof v !== 'boolean') this.errors[f] = 'debe ser true o false';
    else this.out[f] = v;
    return this;
  }

  locale(f) {
    this.text(f, { max: 10 });
    if (this.out[f] && !LOCALE.test(this.out[f])) this.errors[f] = 'formato de idioma inválido (ej. en, es, ko, pt-BR)';
    return this;
  }

  result(entity) {
    if (Object.keys(this.errors).length) {
      throw new ValidationError(`Datos inválidos para ${entity}`, { fields: this.errors });
    }
    if (this.partial && Object.keys(this.out).length === 0) {
      throw new ValidationError(`No se envió ningún campo para modificar ${entity}`);
    }
    return this.out;
  }
}

export function validateMovie(input, { partial = false } = {}) {
  return new FieldChecker(input, partial)
    .text('title', { required: true })
    .text('original_title')
    .locale('locale')
    .date('release_date')
    .int('runtime', { min: 1, max: 1000 })
    .bool('available_globally')
    .result('movie');
}

export function validateTvShow(input, { partial = false } = {}) {
  return new FieldChecker(input, partial)
    .text('title', { required: true })
    .text('original_title')
    .locale('locale')
    .date('release_date')
    .bool('available_globally')
    .result('tv_show');
}

export function validateSeason(input, { partial = false, requireShow = true } = {}) {
  const c = new FieldChecker(input, partial)
    .text('title', { required: true })
    .text('original_title')
    .date('release_date')
    .int('runtime', { min: 1, max: 100_000 })
    .int('season_number', { min: 0, max: 1000 });
  if (requireShow) c.int('tv_show_id', { required: true, min: 1, max: Number.MAX_SAFE_INTEGER });
  return c.result('season');
}

export function parseId(raw, name = 'id') {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n <= 0) throw new ValidationError(`El parámetro ${name} debe ser un entero positivo`);
  return n;
}

export function parsePaging(q) {
  const page = Math.max(1, Number.parseInt(q.page ?? '1', 10) || 1);
  const size = Math.min(100, Math.max(1, Number.parseInt(q.size ?? '24', 10) || 24));
  const search = typeof q.q === 'string' ? q.q.trim().slice(0, 100) : '';
  return { page, size, offset: (page - 1) * size, search };
}

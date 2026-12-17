// Utilidades SQL compartidas por los repositorios. Todas las consultas son parametrizadas
// ($1, $2, ...), por lo que la entrada del usuario nunca se concatena al SQL (anti inyección).

/** Construye "col1 = $1, col2 = $2" solo con columnas de la lista blanca. */
export function buildSet(data, allowed, startIndex = 1) {
  const cols = Object.keys(data).filter((k) => allowed.includes(k));
  const sets = cols.map((c, i) => `${c} = $${startIndex + i}`);
  return { clause: sets.join(', '), values: cols.map((c) => data[c]), next: startIndex + cols.length };
}

/** Construye la lista de columnas y parámetros para un INSERT. */
export function buildInsert(data, allowed) {
  const cols = Object.keys(data).filter((k) => allowed.includes(k));
  return {
    columns: cols.join(', '),
    params: cols.map((_, i) => `$${i + 1}`).join(', '),
    values: cols.map((c) => data[c]),
    count: cols.length,
  };
}

/** Escapa comodines de LIKE para búsquedas por título. */
export const likePattern = (s) => `%${s.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

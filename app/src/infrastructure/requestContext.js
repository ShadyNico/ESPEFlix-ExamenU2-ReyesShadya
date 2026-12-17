import { AsyncLocalStorage } from 'node:async_hooks';

// Contexto por solicitud (requestId, usuario autenticado) disponible en cualquier capa
// sin pasarlo como parámetro: el logger lo agrega automáticamente a cada registro, lo que
// permite localizar en Loki todos los eventos de una misma operación.
const storage = new AsyncLocalStorage();

export const requestContext = {
  run(ctx, fn) {
    return storage.run(ctx, fn);
  },
  get() {
    return storage.getStore();
  },
  setUser(user) {
    const s = storage.getStore();
    if (s) s.user = user;
  },
};

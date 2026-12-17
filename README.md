# ESPEFlix — Plataforma de streaming sobre NetflixDB

Examen práctico de la Unidad 2 de Aplicaciones Distribuidas (ESPE Santo Domingo).
Autora: Shadya Nicole Reyes Zambrano.

Es una aplicación web inspirada en una plataforma de streaming que usa la base de datos **NetflixDB**
(`movie`, `tv_show`, `season`, `view_summary`). Integra:

- **CRUD completos** de películas, series y temporadas, con **eliminación lógica** (soft delete).
- **OAuth 2.0 + OpenID Connect con Auth0** (inicio de sesión con Google), con validación del ID token RS256 mediante JWKS.
- **JWT propio (HS256)** para proteger la API y **RBAC** con roles `VIEWER` y `ADMIN`.
- **SOLID** y los patrones **Proxy** (`SecuredServiceProxy`) y **Observer** (`EventBus`).
- **Transacciones ACID** (`TransactionRunner`): serie + temporadas con COMMIT o ROLLBACK.
- **Manejo de errores** con respuestas controladas 400/401/403/404/409/500.
- **Observabilidad**: logs JSON estructurados enviados a **Grafana Loki** y un dashboard provisionado en **Grafana**.

## Arquitectura

```
Navegador (SPA HTML/JS) ──cookie de sesión──► /auth/*  ──OIDC (code + PKCE)──► Auth0 ──► Google
        │  Authorization: Bearer <JWT HS256>
        ▼
Express (Node.js 22) ─ requestLogging ─ authenticate (401) ─ rutas ─► SecuredServiceProxy (403)
        │                                                            ▼
        │                                         Servicios (Movie/TvShow/Season/Stats/User)
        │                                            │ TransactionRunner (BEGIN/COMMIT/ROLLBACK)
        │                                            ▼
        │                                         Repositorios ──► PostgreSQL 16 (NetflixDB + migraciones)
        └── pino + pino-loki ──► Loki :3100 ──► Grafana :3001 (Explore + dashboard)
```

| Servicio | Puerto | Imagen |
|---|---|---|
| `espeflix-app` | 3000 | `node:22-alpine` (build `./app`) |
| `espeflix-postgres` | 5435 → 5432 | `postgres:16-alpine` |
| `espeflix-loki` | 3100 | `grafana/loki:3.5.3` |
| `espeflix-grafana` | 3001 → 3000 | `grafana/grafana:12.1.1` |

## Requisitos

- Docker Desktop con Docker Compose v2.
- Node.js 20 o superior (solo para los scripts de pruebas y capturas).
- Un tenant de Auth0 con una **Regular Web Application**:
  - Allowed Callback URLs: `http://localhost:3000/auth/auth0/callback`
  - Allowed Logout URLs: `http://localhost:3000`
  - Conexión social `google-oauth2` habilitada para la aplicación.

## Ejecución

```powershell
copy .env.example .env      # complete AUTH0_* y genere secretos aleatorios
docker compose up -d --build
```

- Aplicación: http://localhost:3000
- Grafana: http://localhost:3001 (usuario y clave de `.env`), dashboard **ESPEFlix > ESPEFlix - Observabilidad (Loki)**

En el primer arranque PostgreSQL ejecuta, en orden:
`db/init/01_netflixdb.sql` (NetflixDB original) → `db/migrations/001_*.sql` → `002_*.sql` → `003_*.sql`.

Todo usuario nuevo entra como `VIEWER`. Para designar al primer administrador:

```powershell
Get-Content db\scripts\promover_admin.sql -Raw | docker exec -i espeflix-postgres psql -U espeflix -d netflixdb -v "email='su_correo@dominio'"
```

(o escriba su correo en `ADMIN_EMAILS` antes del primer inicio de sesión). Después, un ADMIN puede cambiar roles en **Administración > Usuarios y roles**.

## Modificaciones al esquema (`db/migrations`)

| Migración | Cambios |
|---|---|
| `001_usuarios_roles_auditoria.sql` | Tablas `app_role`, `app_permission`, `role_permission`, `app_user` (usuarios federados de Auth0) y `audit_log`. Datos semilla de RBAC. |
| `002_eliminacion_logica_y_restricciones.sql` | Columnas `deleted_date` y `deleted_by` en `movie`, `tv_show` y `season`. El título único de `tv_show` pasa a ser un índice único parcial para series activas. Restricciones CHECK de duración y número de temporada, e índices de apoyo. |
| `003_sesiones.sql` | Tabla `app_session` (sesiones de `express-session`). |

Las tablas originales y sus FK (`season → tv_show`, `view_summary → movie/season`) se conservan.
La eliminación es **lógica**, para no romper ni borrar el historial de `view_summary`.

## API

Todas las rutas `/api/*` (excepto `health` y `config`) exigen `Authorization: Bearer <JWT>`.
El JWT se obtiene con `POST /auth/token` estando autenticado con Auth0.

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/home`, `/api/stats/weekly?end=`, `/api/stats/dashboard` | `read:catalog` |
| GET | `/api/movies?q=&page=&size=`, `/api/movies/:id` | `read:catalog` |
| POST / PUT / DELETE | `/api/movies`, `/api/movies/:id` | `write:catalog` / `delete:catalog` |
| GET | `/api/tv-shows`, `/api/tv-shows/:id`, `/api/tv-shows/:id/seasons` | `read:catalog` |
| POST / PUT / DELETE | `/api/tv-shows`, `/api/tv-shows/:id` | `write:catalog` / `delete:catalog` |
| POST | `/api/tv-shows/with-seasons` (transacción; cabecera opcional `X-Simulate-Failure: true`) | `write:catalog` |
| GET | `/api/seasons?tv_show_id=`, `/api/seasons/:id` | `read:catalog` |
| POST / PUT / DELETE | `/api/seasons`, `/api/seasons/:id` | `write:catalog` / `delete:catalog` |
| GET / PUT | `/api/admin/users`, `/api/admin/users/:id/role`, `/api/admin/roles` | `manage:users` |
| GET | `/api/admin/audit` | `read:audit` |

Rutas de autenticación: `GET /auth/login?connection=google-oauth2`, `GET /auth/auth0/callback`,
`GET /auth/me`, `POST /auth/token` (`{ "ttlSeconds": n }` opcional), `GET /auth/logout`.

## Pruebas y evidencias

Los scripts de `scripts/` usan Microsoft Edge mediante `playwright-core`:

```powershell
cd scripts; npm install; cd ..
node scripts/login.mjs <carpeta>            # inicio de sesión interactivo con Auth0 + Google
node scripts/pruebas-api.mjs <carpeta>      # 30 pruebas funcionales de la API (reporte HTML/JSON)
node scripts/capturas.mjs viewer|admin <carpeta>
node scripts/capturas-grafana.mjs <carpeta>
node scripts/terminal-capturas.mjs <carpeta> scripts/capturas-bd.json
```

## Consultas LogQL útiles

```logql
{service="espeflix-api"} | json
{service="espeflix-api", category="error"} | json | event="error.unhandled"
{service="espeflix-api"} | json | requestId="<id>"
{service="espeflix-api", category="security"} | json | event=~"auth.unauthenticated|auth.forbidden"
{service="espeflix-api", category="tx"} | json | event=~"tx.commit|tx.rollback"
sum by (statusCode) (count_over_time({service="espeflix-api", category="http"} | json | event="request.completed" [5m]))
```

## Estructura

```
espeflix/
├── docker-compose.yml          .env.example
├── db/init/01_netflixdb.sql    db/migrations/00{1,2,3}_*.sql    db/scripts/promover_admin.sql
├── observability/              loki-config.yaml, provisioning y dashboard de Grafana
├── app/
│   ├── Dockerfile  package.json
│   ├── public/                 index.html, app.js, styles.css (SPA)
│   └── src/
│       ├── server.js  container.js  config.js
│       ├── auth/               Auth0Client, TokenService, AuthService
│       ├── security/           SecuredServiceProxy (Proxy + políticas RBAC)
│       ├── events/             EventBus, observadores (Observer)
│       ├── services/           Movie, TvShow, Season, Stats, User, BaseCatalogService
│       ├── repositories/       acceso a datos parametrizado
│       ├── domain/             errores de dominio y validadores
│       ├── infrastructure/     db (TransactionRunner), logger, requestContext, TtlCache
│       └── http/               middleware (logs, 401, manejador de errores), rutas
└── scripts/                    pruebas automatizadas y generación de evidencias
```

Datos: NetflixDB de Luis Rocha (https://github.com/lerocha/netflixdb), licencia indicada en el script original.

# GDE Tracker

## Qué es este proyecto

App para hacer seguimiento de Expedientes Electrónicos (EE) del sistema GDE
(Gestión Documental Electrónica) de la Mesa de Entradas de Lanín, usada por
varias personas del equipo (multiusuario, alta por invitación). Objetivos:

1. Mostrar cuántos expedientes hay en el **buzón individual** de cada usuario
   y en el **buzón grupal** compartido de la mesa de entradas.
2. Registrar, por expediente, si se **tramitó** o no, si se **resolvió** o no, y
   **cómo** se resolvió (tabla `revisiones`).
3. Avisar **dentro de la app** (badge/alerta en el Navbar) cuando aparece un EE
   nuevo en cualquiera de los dos buzones. Decisión tomada: sin notificaciones
   nativas del SO ni email, sólo in-app vía polling.

Arrancó como prototipo single-user (SQLite, un solo usuario de GDE, sin
login). El 2026-09-14 se migró a una arquitectura multiusuario sobre
Supabase — ver abajo.

## Arquitectura (multiusuario, Supabase)

- **`frontend/`**: React 19 + React Router 7 + Tailwind CSS (Create React App
  / react-scripts). Dev server en `http://localhost:3000` (o el puerto que
  esté libre — `PORT=3001 npm start` si 3000 ya está tomado por otro
  proyecto). Habla **directo con Supabase** (`@supabase/supabase-js`, sesión
  del usuario vía Supabase Auth) para todo lo que es datos: expedientes,
  revisiones, observaciones. La autorización la resuelve RLS en Postgres, no
  el frontend. Login solo por invitación (sin pantalla de registro): el
  usuario se crea desde el dashboard de Supabase (Authentication → Users).
  `frontend/src/AuthContext.jsx` maneja la sesión; `frontend/src/api.js`
  centraliza todas las queries a Supabase.
- **`backend/`**: Node.js (ESM) + Express. Dejó de ser una API CRUD — ahora
  es **solo el worker de sincronización con GDE**: hace login en GDE
  (Playwright, `backend/gdeSync.js`) con las credenciales de CADA usuario
  (cifradas en Supabase, nunca en texto plano ni expuestas al cliente),
  scrapea su buzón individual + el grupal compartido, y escribe los
  resultados en Supabase con la `service_role` key (bypassea RLS). Expone
  solo dos rutas HTTP autenticadas por JWT de Supabase: `POST
  /sync/ejecutar` (sync on-demand del usuario dueño del token) y `POST
  /gde-credenciales` (cargar/actualizar las credenciales de GDE propias — es
  la única vía posible, porque `gde_credenciales` es deny-by-default para
  cualquiera que no sea `service_role`). Un cron interno
  (`GDE_SYNC_ENABLED`/`SYNC_INTERVAL_MINUTES` en `backend/.env`, apagado por
  defecto) recorre secuencialmente todos los usuarios con credenciales
  activas. Pensado para desplegarse en Render (todavía no desplegado).
  `backend/database.js` (better-sqlite3) quedó sin uso, no forma parte del
  flujo actual.
- **Supabase** (Postgres + Auth + RLS): esquema en `supabase/schema.sql`
  (tablas `perfiles`, `gde_credenciales`, `expedientes`, `revisiones`,
  `observaciones`, `sync_log`, políticas RLS) y `supabase/extensiones.sql`
  (vista `expedientes_resumen`, funciones `no_vistos()`,
  `sync_upsert_expediente()`, `sync_marcar_fuera_de_buzon()`, y la FK
  `observaciones.usuario_id → perfiles.id` que hace falta para que
  PostgREST pueda embeder el nombre del autor). Correr **schema.sql primero,
  extensiones.sql después**, completos, en el SQL Editor de Supabase — ya se
  corrieron ambos en el proyecto real ("GDE Tracker") y se verificó el flujo
  end-to-end (`npm run sync:test` sincronizó datos reales de GDE contra la
  base). `expedientes.usuario_id = NULL` es la fila del buzón grupal
  compartido; no-NULL es la fila individual privada de ese usuario.
- Sincronización con GDE: la lógica de scraping en sí (login, selectores ZK
  Framework, paginación) sigue siendo la misma que en el prototipo
  single-user, ahora parametrizada por usuario. Ver `.claude/agents/backend.md`
  para las notas técnicas de GDE (todo es ZK Framework, sin API REST —
  selectores estables que hay que usar, paginación, etc.) y para la
  heurística de "tramitado/resuelto" (aproximada, no viene de una fuente
  100% confiable en GDE todavía).

## Estado actual (multiusuario sobre Supabase, no producción)

Funcionalidad (sin cambios de comportamiento respecto al prototipo
single-user, solo cambió de dónde vienen/adónde van los datos):

- `/expedientes` separa el buzón individual, el grupal y "Tramitado" (antes
  "Fuera de buzón") en pestañas (`ExpedientesList.jsx` + `ExpedientesTable.jsx`),
  muestra el remitente (`usuario_anterior`) y la fecha en formato DD/MM/AAAA
  HH:mm. Botón "Sincronizar ahora" (dispara `POST /sync/ejecutar` contra el
  backend, y hace polling a la tabla `sync_log` en Supabase esperando el
  resultado).
- "Revisado": checkbox manual por fila + checkbox "tildar todos" en el header
  de esa columna, independiente del `visto` automático. Update directo a
  `expedientes` en Supabase (columna con grant explícito para `authenticated`).
- "Observaciones": historial de notas por expediente (tabla `observaciones`)
  con autor, fecha/hora, y edición/borrado — colaborativo (cualquiera con
  acceso a la fila puede editar/borrar cualquier nota, no solo las propias,
  a propósito). El autor ahora sale de la sesión real (Supabase Auth +
  `perfiles.nombre`), ya no es un nombre libre en `localStorage`.
- "Tramitado por": campo manual (GDE no lo expone de forma confiable), solo
  en la pestaña "Tramitado".
- "Revisiones" (el registro automático de la sincronización) muestra número
  y carátula real del expediente, más nuevo primero.
- Badge de notificaciones en el Navbar (rpc `no_vistos()`, polling 30s) y el
  indicador de salud del sync ("Sync GDE · hace N min", rojo si falló o
  pasaron >25 min, leído directo de `sync_log`) — se agregó originalmente
  después de un incidente real donde un login intermitente falló y dejó
  ~1h27 sin sincronizar sin que nada lo mostrara. `gdeSync.js` reintenta el
  login hasta 3 veces antes de darse por vencido.
- `/config`: cada usuario carga/actualiza sus propias credenciales de GDE
  (`POST /gde-credenciales`, cifradas server-side).

Estado de la migración a Supabase (2026-09-14):

- Proyecto Supabase real ("GDE Tracker") con `schema.sql` +
  `extensiones.sql` ya corridos. Verificado end-to-end con
  `npm run sync:test`: sincronizó datos reales de GDE (buzón individual +
  grupal) contra la base.
- Un solo usuario invitado hasta ahora (el dueño del proyecto). Falta
  invitar al resto del equipo desde el dashboard de Supabase cuando se
  quiera sumar gente.
- `GDE_SYNC_ENABLED=false` en `backend/.env` — el cron multiusuario está
  apagado a propósito hasta confirmar que el flujo manual (`/config` +
  "Sincronizar ahora") funciona bien para más de un usuario.
- Backend todavía no desplegado en Render (corre solo local por ahora).
- Bug encontrado y corregido durante la verificación: PostgREST no puede
  embeder `perfiles` en una query a `observaciones` sin una foreign key
  directa entre esas dos tablas (antes solo existía `observaciones.usuario_id
  → auth.users`, no `→ perfiles`) — se agregó esa FK en `extensiones.sql`.
- Nota de entorno: si `better-sqlite3` tira `ERR_DLOPEN_FAILED` por
  `NODE_MODULE_VERSION`, correr `npm rebuild better-sqlite3` en `backend/`
  (ya no se usa en el flujo actual, pero el paquete sigue en
  `package.json`).

## Convenciones

- Dominio en español: expediente, carátula, buzón, EE (Expediente
  Electrónico), tramitar, resolver.
- Backend en ES modules (`"type": "module"` en `package.json`).
- Supabase (Postgres) como única base de datos, sin ORM — SQL plano en
  `supabase/*.sql` y queries de `supabase-js` en el frontend.

## Comandos

- Frontend: `cd frontend && npm start` (puerto 3000; usar
  `PORT=3001 npm start` si 3000 ya está tomado por otro proyecto local)
- Backend: `cd backend && npm start` (puerto 4004)
- Test de sync end-to-end: `cd backend && npm run sync:test` (necesita
  `SYNC_TEST_USUARIO_ID` + `GDE_USER`/`GDE_PASS` en `backend/.env`)

## Agentes de este proyecto

- `.claude/agents/frontend.md` — a cargo de todo lo que vive en `frontend/`.
- `.claude/agents/backend.md` — a cargo de la API en `backend/` y la futura
  integración/scraping de GDE.

Coordinar el contrato de la API (shapes de respuesta, nombres de campos,
buzón individual vs. grupal, marca de "nuevo/visto") entre ambos agentes antes
de asumir un formato de datos.

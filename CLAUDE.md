# GDE Tracker

## Qué es este proyecto

App personal para hacer seguimiento de Expedientes Electrónicos (EE) del sistema
GDE (Gestión Documental Electrónica) de la Mesa de Entradas de Lanín. Objetivos:

1. Mostrar cuántos expedientes hay en el **buzón individual** del usuario y en el
   **buzón grupal** de la mesa de entradas.
2. Registrar, por expediente, si se **tramitó** o no, si se **resolvió** o no, y
   **cómo** se resolvió (tabla `revisiones`).
3. Avisar **dentro de la app** (badge/alerta en el Navbar) cuando aparece un EE
   nuevo en cualquiera de los dos buzones. Decisión tomada: sin notificaciones
   nativas del SO ni email, sólo in-app vía polling.

## Arquitectura

- `frontend/`: React 19 + React Router 7 + Tailwind CSS (Create React App /
  react-scripts). Dev server en `http://localhost:3000`.
- `backend/`: Node.js (ESM) + Express + better-sqlite3. Sirve en
  `http://localhost:4004`. Base de datos: `backend/expedientes.db` (SQLite).
- Sincronización con GDE: **implementada y probada** (`backend/gdeSync.js`,
  Playwright). Login + lectura del buzón individual y grupal del módulo
  Expediente Electrónico, con paginación. Corre manualmente con
  `npm run sync:test`; el cron automático (cada `SYNC_INTERVAL_MINUTES`,
  default 15) está apagado por defecto (`GDE_SYNC_ENABLED=false` en
  `backend/.env`) hasta activarlo a propósito. Ver
  `.claude/agents/backend.md` para las notas técnicas de GDE (todo es ZK
  Framework, sin API REST — selectores estables que hay que usar, paginación,
  etc.) y para la heurística de "tramitado/resuelto" (aproximada, no viene de
  una fuente 100% confiable en GDE todavía).

## Estado actual (esqueleto, no producción)

- Backend: CRUD básico para `expedientes` y `revisiones` en `backend/server.js`,
  única conexión a la base vía `better-sqlite3` (el wrapper duplicado
  `backend/db.js` con `sqlite`/`sqlite3` fue eliminado, junto con esas
  dependencias no usadas en `package.json`).
- Frontend: rutas armadas en `App.js` (ya sin el `<Routes>` duplicado que
  tenía antes). Tailwind CSS estaba instalado pero nunca quedó conectado al
  build (sin `tailwind.config.js` ni directivas `@tailwind`, así que todas
  las clases de `Navbar.jsx` no hacían nada) — ya está arreglado: se bajó
  `tailwindcss` a v3 (react-scripts sin ejectar sólo soporta el plugin
  PostCSS de esa versión), se agregó `tailwind.config.js` y las directivas en
  `src/index.css`. `Home.jsx`, `ExpedientesPage.jsx` y `RevisionesPage.jsx`
  ya no son stubs: consumen `ExpedientesList.jsx`/`RevisionesList.jsx`
  (`ExpedientesList.tsx`, vacío, se eliminó a favor de `.jsx` para
  consistencia — no hay `tsconfig.json` en el proyecto) que hacen fetch a
  `GET /expedientes` y `GET /revisiones` vía `src/api.js`
  (`REACT_APP_API_URL`, default `http://localhost:4004`), con estados de
  carga/error/vacío.
- Backend: se agregó `app.use(cors())` en `server.js` para que el frontend
  (puerto 3000) pueda consumir la API (puerto 4004) sin bloqueos de CORS.
  Sincronización con GDE ya implementada y probada (ver arriba); expone
  `GET /notificaciones/no-vistos`, `POST /notificaciones/marcar-vistos`,
  `GET /sync/estado`, `POST /sync/ejecutar`.
- Badge de notificaciones consumido en el Navbar (polling cada 30s a
  `/notificaciones/no-vistos`); se limpia al visitar `/expedientes`. También
  hay un indicador de salud del sync ("Sync GDE · hace N min", en rojo si el
  último intento falló o pasaron más de 25 min) que consume `GET /sync/estado`
  — se agregó después de un incidente real: un login intermitente falló y
  dejó ~1h27 sin sincronizar sin que nada lo mostrara. `gdeSync.js` ahora
  reintenta el login hasta 3 veces antes de darse por vencido.
- `/expedientes` separa el buzón individual, el grupal y "Tramitado" (antes
  "Fuera de buzón") en pestañas (`ExpedientesList.jsx` + `ExpedientesTable.jsx`),
  muestra el remitente (`usuario_anterior`) y la fecha en formato DD/MM/AAAA
  HH:mm (reordenando el texto que ya manda GDE, sin conversión de huso
  horario). Botón "Sincronizar ahora" (dispara `POST /sync/ejecutar` y
  hace polling a `/sync/estado`).
- "Revisado": checkbox manual por fila + checkbox "tildar todos" en el header
  de esa columna (aplica a la pestaña visible), independiente del `visto`
  automático. Persiste en `POST /expedientes/:id/revisado` y
  `POST /expedientes/revisado-masivo`.
- "Observaciones": historial de notas por expediente (tabla `observaciones`,
  no un campo suelto) con usuario, fecha/hora, y edición/borrado. Se abre en
  un modal desde la tabla. El "usuario" se identifica con un nombre que cada
  quien carga una vez y queda guardado en `localStorage` del navegador (no
  hay login real en la app). Endpoints: `GET/POST /expedientes/:id/observaciones`,
  `PUT/DELETE /observaciones/:id`. `GET /expedientes` trae además
  `observaciones_cantidad` y la última (`ultima_observacion_texto`/`_usuario`)
  para poder mostrar un adelanto en la fila sin abrir el modal.
- "Tramitado por": campo manual (no lo llena la sincronización, GDE no lo
  expone de forma confiable) que sólo aparece en la pestaña "Tramitado".
  `POST /expedientes/:id/tramitado-por`.
- "Revisiones" (el registro automático de la sincronización) ahora muestra el
  número y carátula real del expediente en vez del ID interno, más nuevo
  primero, con una explicación en la página de que es un log de sistema y no
  las notas manuales del usuario.
- Nota de entorno: si `better-sqlite3` tira `ERR_DLOPEN_FAILED` por
  `NODE_MODULE_VERSION`, correr `npm rebuild better-sqlite3` en `backend/`
  (el binario nativo quedó compilado para otra versión de Node).

## Convenciones

- Dominio en español: expediente, carátula, buzón, EE (Expediente
  Electrónico), tramitar, resolver.
- Backend en ES modules (`"type": "module"` en `package.json`).
- SQLite como única base de datos, sin ORM.

## Comandos

- Frontend: `cd frontend && npm start` (puerto 3000)
- Backend: `cd backend && npm start` (puerto 4004)

## Agentes de este proyecto

- `.claude/agents/frontend.md` — a cargo de todo lo que vive en `frontend/`.
- `.claude/agents/backend.md` — a cargo de la API en `backend/` y la futura
  integración/scraping de GDE.

Coordinar el contrato de la API (shapes de respuesta, nombres de campos,
buzón individual vs. grupal, marca de "nuevo/visto") entre ambos agentes antes
de asumir un formato de datos.

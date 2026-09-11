import Database from "better-sqlite3";

export const db = new Database("expedientes.db");

db.prepare(
  `
  CREATE TABLE IF NOT EXISTS expedientes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    numero TEXT UNIQUE,
    caratula TEXT,
    fecha TEXT,
    estado TEXT
  )
`
).run();

// Registro automático que arma la sincronización (altas, cambios de estado,
// caídas de buzón). Es un log de sistema, no las notas manuales del usuario
// (esas viven en la tabla `observaciones`, más abajo).
db.prepare(
  `
  CREATE TABLE IF NOT EXISTS revisiones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expediente_id INTEGER,
    observacion TEXT,
    fecha TEXT,
    FOREIGN KEY (expediente_id) REFERENCES expedientes(id)
  )
`
).run();

db.prepare(
  `
  CREATE TABLE IF NOT EXISTS sync_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fecha TEXT NOT NULL,
    ok INTEGER NOT NULL,
    mensaje TEXT
  )
`
).run();

// Notas manuales del usuario sobre un expediente: historial con autor, fecha
// y soporte de edición/borrado (a diferencia de `revisiones`, que es de sólo
// lectura y la escribe la sincronización).
db.prepare(
  `
  CREATE TABLE IF NOT EXISTS observaciones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expediente_id INTEGER NOT NULL,
    texto TEXT NOT NULL,
    usuario TEXT,
    fecha TEXT NOT NULL,
    editado_en TEXT,
    FOREIGN KEY (expediente_id) REFERENCES expedientes(id)
  )
`
).run();

// Columnas que la sincronización con GDE necesita y que la tabla original
// (pensada para carga manual) no tenía. Se agregan de forma idempotente.
const columnasExpedientes = new Set(
  db.prepare("PRAGMA table_info(expedientes)").all().map((c) => c.name)
);

const migracionesExpedientes = {
  buzon: "TEXT", // 'individual' | 'grupal' | NULL (ya no está en ningún buzón)
  codigo_tramite: "TEXT",
  motivo: "TEXT",
  usuario_anterior: "TEXT",
  visto: "INTEGER NOT NULL DEFAULT 1",
  actualizado_en: "TEXT",
  revisado: "INTEGER NOT NULL DEFAULT 0", // marcado a mano por el usuario, no lo toca la sincronización
  tramitado_por: "TEXT", // manual: GDE no expone de forma confiable quién lo tramitó
};

for (const [columna, tipo] of Object.entries(migracionesExpedientes)) {
  if (!columnasExpedientes.has(columna)) {
    db.prepare(`ALTER TABLE expedientes ADD COLUMN ${columna} ${tipo}`).run();
  }
}

// La primera versión de "observaciones" era un único campo de texto en
// `expedientes`. Se reemplazó por la tabla de arriba (con historial, autor y
// edición/borrado) — migramos cualquier dato viejo como primera entrada y
// sacamos la columna para no dejar dos fuentes de verdad.
if (columnasExpedientes.has("observaciones")) {
  const filasConObservacion = db
    .prepare(
      "SELECT id, observaciones FROM expedientes WHERE observaciones IS NOT NULL AND TRIM(observaciones) != ''"
    )
    .all();
  const insertarObservacion = db.prepare(
    "INSERT INTO observaciones (expediente_id, texto, usuario, fecha) VALUES (?, ?, NULL, ?)"
  );
  const ahora = new Date().toISOString();
  for (const fila of filasConObservacion) {
    insertarObservacion.run(fila.id, fila.observaciones, ahora);
  }
  db.prepare("ALTER TABLE expedientes DROP COLUMN observaciones").run();
}

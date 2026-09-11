import "dotenv/config";
import express from "express";
import cors from "cors";
import cron from "node-cron";
import { db } from "./database.js";
import { runSync } from "./gdeSync.js";

const app = express();
const port = 4004;

// Middlewares
app.use(cors());
app.use(express.json());

// GET todos los expedientes, con un resumen de sus observaciones (cantidad y
// la más reciente) para poder mostrar algo en la fila sin abrir el modal.
app.get("/expedientes", (req, res) => {
  try {
    const rows = db
      .prepare(
        `
        SELECT
          expedientes.*,
          (SELECT COUNT(*) FROM observaciones WHERE observaciones.expediente_id = expedientes.id)
            AS observaciones_cantidad,
          (SELECT texto FROM observaciones WHERE observaciones.expediente_id = expedientes.id
            ORDER BY fecha DESC LIMIT 1) AS ultima_observacion_texto,
          (SELECT usuario FROM observaciones WHERE observaciones.expediente_id = expedientes.id
            ORDER BY fecha DESC LIMIT 1) AS ultima_observacion_usuario
        FROM expedientes
      `
      )
      .all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST nuevo expediente
app.post("/expedientes", (req, res) => {
  const { numero, caratula, fecha, estado } = req.body;
  try {
    const stmt = db.prepare(`
      INSERT INTO expedientes (numero, caratula, fecha, estado)
      VALUES (?, ?, ?, ?)
    `);
    const result = stmt.run(numero, caratula, fecha, estado);
    res
      .status(201)
      .json({ id: result.lastInsertRowid, numero, caratula, fecha, estado });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST marcar un expediente como revisado / no revisado (a mano, por el usuario)
app.post("/expedientes/:id/revisado", (req, res) => {
  const { id } = req.params;
  const { revisado } = req.body || {};
  try {
    const stmt = db.prepare("UPDATE expedientes SET revisado = ? WHERE id = ?");
    const result = stmt.run(revisado ? 1 : 0, id);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Expediente no encontrado." });
    }
    res.json({ id: Number(id), revisado: revisado ? 1 : 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST marcar revisado/no revisado para varios expedientes a la vez (botón "tildar todos")
app.post("/expedientes/revisado-masivo", (req, res) => {
  const { ids, revisado } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "Se requiere un array 'ids' no vacío." });
  }
  try {
    const stmt = db.prepare("UPDATE expedientes SET revisado = ? WHERE id = ?");
    const transaccion = db.transaction((lista) => {
      for (const id of lista) stmt.run(revisado ? 1 : 0, id);
    });
    transaccion(ids);
    res.json({ actualizados: ids.length, revisado: revisado ? 1 : 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST asignar quién tramitó un expediente (manual: GDE no lo expone de forma
// confiable vía scraping, ver notas en .claude/agents/backend.md)
app.post("/expedientes/:id/tramitado-por", (req, res) => {
  const { id } = req.params;
  const { tramitado_por } = req.body || {};
  try {
    const stmt = db.prepare("UPDATE expedientes SET tramitado_por = ? WHERE id = ?");
    const result = stmt.run(tramitado_por || null, id);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Expediente no encontrado." });
    }
    res.json({ id: Number(id), tramitado_por: tramitado_por || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET observaciones manuales de un expediente (más nuevas primero)
app.get("/expedientes/:id/observaciones", (req, res) => {
  const { id } = req.params;
  try {
    const rows = db
      .prepare("SELECT * FROM observaciones WHERE expediente_id = ? ORDER BY fecha DESC")
      .all(id);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST nueva observación manual (queda fija; se cambia con PUT/DELETE de abajo)
app.post("/expedientes/:id/observaciones", (req, res) => {
  const { id } = req.params;
  const { texto, usuario } = req.body || {};
  if (!texto || !texto.trim()) {
    return res.status(400).json({ error: "El texto de la observación es obligatorio." });
  }
  const expediente = db.prepare("SELECT id FROM expedientes WHERE id = ?").get(id);
  if (!expediente) {
    return res.status(404).json({ error: "Expediente no encontrado." });
  }
  try {
    const fecha = new Date().toISOString();
    const stmt = db.prepare(
      "INSERT INTO observaciones (expediente_id, texto, usuario, fecha) VALUES (?, ?, ?, ?)"
    );
    const result = stmt.run(id, texto.trim(), usuario || null, fecha);
    res.status(201).json({
      id: result.lastInsertRowid,
      expediente_id: Number(id),
      texto: texto.trim(),
      usuario: usuario || null,
      fecha,
      editado_en: null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT editar una observación manual existente
app.put("/observaciones/:id", (req, res) => {
  const { id } = req.params;
  const { texto, usuario } = req.body || {};
  if (!texto || !texto.trim()) {
    return res.status(400).json({ error: "El texto de la observación es obligatorio." });
  }
  try {
    const editado_en = new Date().toISOString();
    const stmt = db.prepare(
      "UPDATE observaciones SET texto = ?, usuario = ?, editado_en = ? WHERE id = ?"
    );
    const result = stmt.run(texto.trim(), usuario || null, editado_en, id);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Observación no encontrada." });
    }
    res.json({ id: Number(id), texto: texto.trim(), usuario: usuario || null, editado_en });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE borrar una observación manual
app.delete("/observaciones/:id", (req, res) => {
  const { id } = req.params;
  try {
    const result = db.prepare("DELETE FROM observaciones WHERE id = ?").run(id);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Observación no encontrada." });
    }
    res.json({ eliminado: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET todas las revisiones (registro automático de la sincronización, con el
// número/carátula del expediente para que sea legible)
app.get("/revisiones", (req, res) => {
  try {
    const rows = db
      .prepare(
        `
        SELECT
          revisiones.*,
          expedientes.numero AS expediente_numero,
          expedientes.caratula AS expediente_caratula
        FROM revisiones
        LEFT JOIN expedientes ON expedientes.id = revisiones.expediente_id
        ORDER BY revisiones.id DESC
        LIMIT 200
      `
      )
      .all();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST nueva revisión
app.post("/revisiones", (req, res) => {
  const { expediente_id, observacion, fecha } = req.body;

  const expediente = db
    .prepare("SELECT * FROM expedientes WHERE id = ?")
    .get(expediente_id);
  if (!expediente) {
    return res
      .status(400)
      .json({ error: "El expediente especificado no existe." });
  }

  try {
    const stmt = db.prepare(`
      INSERT INTO revisiones (expediente_id, observacion, fecha)
      VALUES (?, ?, ?)
    `);
    const result = stmt.run(expediente_id, observacion, fecha);
    res
      .status(201)
      .json({ id: result.lastInsertRowid, expediente_id, observacion, fecha });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET revisiones por expediente
app.get("/expedientes/:id/revisiones", (req, res) => {
  const expediente_id = req.params.id;
  try {
    const rows = db
      .prepare(
        `
      SELECT * FROM revisiones WHERE expediente_id = ?
    `
      )
      .all(expediente_id);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET cantidad de expedientes no vistos por buzón (para el badge del navbar)
app.get("/notificaciones/no-vistos", (req, res) => {
  try {
    const filas = db
      .prepare(
        "SELECT buzon, COUNT(*) as cantidad FROM expedientes WHERE visto = 0 GROUP BY buzon"
      )
      .all();
    const resultado = { individual: 0, grupal: 0 };
    for (const fila of filas) {
      if (fila.buzon === "individual" || fila.buzon === "grupal") {
        resultado[fila.buzon] = fila.cantidad;
      }
    }
    resultado.total = resultado.individual + resultado.grupal;
    res.json(resultado);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST marcar como vistos (opcionalmente filtrando por buzon)
app.post("/notificaciones/marcar-vistos", (req, res) => {
  const { buzon } = req.body || {};
  try {
    const stmt = buzon
      ? db.prepare("UPDATE expedientes SET visto = 1 WHERE visto = 0 AND buzon = ?")
      : db.prepare("UPDATE expedientes SET visto = 1 WHERE visto = 0");
    const result = buzon ? stmt.run(buzon) : stmt.run();
    res.json({ actualizados: result.changes });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET estado de la última sincronización con GDE
app.get("/sync/estado", (req, res) => {
  try {
    const ultimo = db
      .prepare("SELECT * FROM sync_log ORDER BY id DESC LIMIT 1")
      .get();
    res.json(ultimo || null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST dispara una sincronización manual con GDE (no espera a que termine)
app.post("/sync/ejecutar", (req, res) => {
  runSync().catch((err) =>
    console.error("Error en sincronización manual con GDE:", err.message)
  );
  res.status(202).json({ mensaje: "Sincronización iniciada." });
});

// Root
app.get("/", (req, res) => {
  res.send(
    "🚀 API de Expedientes funcionando. Probá /expedientes o /revisiones"
  );
});

// Sincronización automática con GDE (deshabilitada hasta confirmar con
// `npm run sync:test` que el login/scraping funciona).
if (process.env.GDE_SYNC_ENABLED === "true") {
  const intervaloMinutos = Number(process.env.SYNC_INTERVAL_MINUTES || 15);
  cron.schedule(`*/${intervaloMinutos} * * * *`, () => {
    runSync().catch((err) =>
      console.error("Error en sincronización programada con GDE:", err.message)
    );
  });
  console.log(`Sincronización con GDE programada cada ${intervaloMinutos} minutos.`);
} else {
  console.log(
    "Sincronización con GDE deshabilitada (GDE_SYNC_ENABLED=true en .env para activarla)."
  );
}

// Iniciar servidor
app.listen(port, () => {
  console.log(`AGUANTE RIVER!! http://localhost:${port}`);
});

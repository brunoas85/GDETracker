import "dotenv/config";
import express from "express";
import cors from "cors";
import cron from "node-cron";
import { supabaseAnon } from "./supabaseAnon.js";
import {
  guardarCredencialGDE,
  leerCredencialGDE,
  listarUsuariosConCredencialesActivas,
} from "./gdeCredenciales.js";
import { runSync } from "./gdeSync.js";

const app = express();
const port = process.env.PORT || 4004;

// Middlewares
app.use(cors());
app.use(express.json());

// Valida el JWT de Supabase Auth que manda el frontend y expone
// req.usuarioId. Reemplaza a la vieja "API abierta": este backend ya no
// sirve datos directo (eso lo hace el frontend hablando con Supabase +
// RLS), solo dispara acciones que necesitan privilegios que el cliente no
// tiene (service_role, credenciales de GDE, Playwright).
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  if (!token) {
    return res.status(401).json({ error: "Falta el header Authorization: Bearer <token>." });
  }

  const { data, error } = await supabaseAnon.auth.getUser(token);
  if (error || !data?.user) {
    return res.status(401).json({ error: "Token inválido o expirado." });
  }

  req.usuarioId = data.user.id;
  next();
}

// POST guarda/actualiza las credenciales de GDE del usuario dueño del JWT.
// Es la única forma de cargarlas: guardar_credencial_gde está revocado para
// el rol authenticated a propósito (ver supabase/schema.sql), así que tiene
// que pasar por acá (service_role).
app.post("/gde-credenciales", requireAuth, async (req, res) => {
  const { gdeUsuario, gdePass } = req.body || {};
  if (!gdeUsuario || !gdePass) {
    return res.status(400).json({ error: "Faltan gdeUsuario / gdePass." });
  }
  try {
    await guardarCredencialGDE(req.usuarioId, gdeUsuario, gdePass);
    res.status(200).json({ guardado: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST dispara una sincronización on-demand para el usuario dueño del JWT
// (no espera a que termine: Playwright puede tardar bastante).
app.post("/sync/ejecutar", requireAuth, async (req, res) => {
  try {
    const credenciales = await leerCredencialGDE(req.usuarioId);
    if (!credenciales) {
      return res.status(400).json({
        error: "Todavía no cargaste tus credenciales de GDE.",
      });
    }
    runSync(req.usuarioId, credenciales).catch((err) =>
      console.error(`Error en sincronización manual (usuario ${req.usuarioId}):`, err.message)
    );
    res.status(202).json({ mensaje: "Sincronización iniciada." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Root / health check
app.get("/", (req, res) => {
  res.send("🚀 GDE Tracker backend (worker) funcionando.");
});

// Sincronización automática con GDE: recorre todos los usuarios con
// credenciales activas y corre el sync de cada uno SECUENCIALMENTE (nada de
// Promise.all — equipo chico, no hace falta paralelismo y evita logins
// simultáneos que puedan levantar sospechas en GDE). Deshabilitada hasta
// confirmar con `npm run sync:test` que el login/scraping funciona para un
// usuario real.
async function correrSyncProgramado() {
  let usuarios;
  try {
    usuarios = await listarUsuariosConCredencialesActivas();
  } catch (err) {
    console.error("No se pudo listar usuarios para el sync programado:", err.message);
    return;
  }

  console.log(`Sync programado: ${usuarios.length} usuario(s) con credenciales activas.`);

  for (const usuarioId of usuarios) {
    try {
      const credenciales = await leerCredencialGDE(usuarioId);
      if (!credenciales) {
        console.warn(`Usuario ${usuarioId} figura activo pero sin credenciales legibles, se salta.`);
        continue;
      }
      const resultado = await runSync(usuarioId, credenciales);
      console.log(`Sync OK usuario ${usuarioId}:`, resultado);
    } catch (err) {
      console.error(`Sync falló para usuario ${usuarioId}:`, err.message);
    }
  }
}

if (process.env.GDE_SYNC_ENABLED === "true") {
  const intervaloMinutos = Number(process.env.SYNC_INTERVAL_MINUTES || 15);
  cron.schedule(`*/${intervaloMinutos} * * * *`, () => {
    correrSyncProgramado().catch((err) =>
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

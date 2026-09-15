import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { supabaseAdmin } from "./supabaseAdmin.js";

const DEBUG_DIR = path.join(process.cwd(), "debug");

const LOGIN_URL =
  "https://cas.gde.gob.ar/acceso/login/?generateToken=true&generateIDP=true&";
// Landing directo al módulo de Expediente Electrónico, pestaña "Buzón de
// Tareas" (individual). Si GDE alguna vez rechaza esta URL directa (por no
// venir de un ticket de SSO válido), la alternativa es navegar clickeando
// desde https://eu.gde.gob.ar/eu-web/ (fila "EE" de "Mis Tareas" -> flecha
// de Acción) en vez de ir directo acá.
const EE_BUZON_URL = "https://eue.gde.gob.ar/expedientes-web/?idUS=buzon";

// Traduce los headers de la grilla de GDE (ZK Framework, ver notas en
// .claude/agents/backend.md) a nombres de campo propios.
const HEADER_MAP = {
  "Tarea/Estado": "estado",
  "Fecha Últ. Modif.": "fecha",
  "Número Expediente": "numero",
  "Código Trámite": "codigoTramite",
  "Descripción del Trámite": "descripcion",
  Motivo: "motivo",
  "Usuario Anterior": "usuarioAnterior",
};

const INTENTOS_LOGIN = 3;

// El widget de login de ZK a veces no llega a sincronizar el valor tipeado
// antes de que se haga clic en "Acceder" (falla intermitente, ya vista en
// producción: quedó logueado "El nombre de usuario es un campo obligatorio"
// con los campos aparentemente completos). Por eso se reintenta desde cero
// (nueva carga de página) en vez de fallar a la primera.
async function login(page, { gdeUsuario, gdePass }) {
  if (!gdeUsuario || !gdePass) {
    throw new Error(
      "Faltan credenciales de GDE para este usuario (gdeUsuario/gdePass)."
    );
  }

  let ultimoError;

  for (let intento = 1; intento <= INTENTOS_LOGIN; intento++) {
    await page.goto(LOGIN_URL, { waitUntil: "domcontentloaded" });

    const campoUsuario = page.locator('input[placeholder="Usuario/Cuil/Cuit"]');
    const campoPassword = page.locator('input[placeholder="Contraseña"]');
    await campoUsuario.fill(gdeUsuario);
    await campoPassword.fill(gdePass);
    // ZK sincroniza el valor de los campos al servidor recién con el
    // blur/change; sin este paso "Acceder" a veces no reacciona.
    await page.keyboard.press("Tab");
    await page.waitForTimeout(500);

    // Verificación extra: si por algún motivo el valor no quedó cargado,
    // reintentar directamente en vez de apretar Acceder a ciegas.
    const valorUsuario = await campoUsuario.inputValue().catch(() => "");
    const valorPassword = await campoPassword.inputValue().catch(() => "");
    if (!valorUsuario || !valorPassword) {
      ultimoError = new Error("Los campos de usuario/contraseña quedaron vacíos tras completarlos.");
      continue;
    }

    await page.getByRole("button", { name: "Acceder" }).click();

    try {
      // Tras loguearse, GDE redirige al Escritorio Único (eu-web).
      await page.waitForURL(/eu-web/, { timeout: 15000 });
      return; // login OK
    } catch (err) {
      ultimoError = err;
    }
  }

  await fs.mkdir(DEBUG_DIR, { recursive: true }).catch(() => {});
  await page
    .screenshot({ path: path.join(DEBUG_DIR, "login-fallido.png") })
    .catch(() => {});
  const urlActual = page.url();
  const textoVisible = await page
    .evaluate(() => document.body.innerText.slice(0, 500))
    .catch(() => "(no se pudo leer)");
  throw new Error(
    `No se pudo loguear tras ${INTENTOS_LOGIN} intentos (seguía en ${urlActual}). ` +
      `Texto visible: "${textoVisible}". Último error: ${ultimoError?.message}. ` +
      `Ver capturas en backend/debug/.`
  );
}

// Lee la grilla (.z-listbox de ZK) que esté actualmente visible en pantalla.
async function leerGrillaVisible(page) {
  await page.waitForSelector(".z-listbox:visible .z-listheader", {
    timeout: 20000,
  });
  return page.evaluate((headerMap) => {
    const grids = Array.from(document.querySelectorAll(".z-listbox")).filter(
      (g) => g.offsetParent !== null
    );
    const grid = grids[0];
    if (!grid) return [];

    const headers = Array.from(grid.querySelectorAll(".z-listheader")).map(
      (h) => h.textContent.trim()
    );
    const filas = Array.from(grid.querySelectorAll(".z-listitem"));

    return filas
      .map((fila) => {
        const celdas = Array.from(fila.querySelectorAll(".z-listcell")).map(
          (c) => c.textContent.trim()
        );
        const obj = {};
        headers.forEach((h, i) => {
          const key = headerMap[h];
          if (key) obj[key] = (celdas[i] || "").replace(/\s+/g, " ").trim();
        });
        return obj;
      })
      .filter((fila) => fila.numero);
  }, HEADER_MAP);
}

// La grilla de GDE pagina de a 30 filas (widget .z-paging de ZK). Si el
// buzón tiene más, hay que ir pasando de página hasta juntarlas todas.
async function leerGrillaCompleta(page) {
  const filas = [];
  const MAX_PAGINAS = 50; // tope de seguridad, no debería hacer falta

  for (let i = 0; i < MAX_PAGINAS; i++) {
    filas.push(...(await leerGrillaVisible(page)));

    const paginacion = await page.evaluate(() => {
      const paging = Array.from(document.querySelectorAll(".z-paging")).find(
        (p) => p.offsetParent !== null
      );
      if (!paging) return null;
      const actual = parseInt(
        paging.querySelector(".z-paging-input")?.value || "1",
        10
      );
      const total = parseInt(
        (paging.querySelector(".z-paging-text")?.textContent || "").replace(
          /\D/g,
          ""
        ),
        10
      );
      return { actual, total };
    });

    if (
      !paginacion ||
      !Number.isFinite(paginacion.total) ||
      paginacion.actual >= paginacion.total
    ) {
      break;
    }

    await page.locator(".z-paging-next:visible").first().click();
    await page.waitForTimeout(800);
    await page
      .waitForLoadState("networkidle", { timeout: 5000 })
      .catch(() => {});
  }

  return filas;
}

async function scrapeBuzones(page) {
  await page.goto(EE_BUZON_URL, { waitUntil: "domcontentloaded" });
  const individual = await leerGrillaCompleta(page);

  await page.getByText("Buzón Grupal", { exact: true }).click();
  await page
    .waitForLoadState("networkidle", { timeout: 5000 })
    .catch(() => {});
  const grupal = await leerGrillaCompleta(page);

  return { individual, grupal };
}

async function registrarLog(usuarioId, ok, mensaje) {
  const { error } = await supabaseAdmin.from("sync_log").insert({
    usuario_id: usuarioId,
    ok,
    mensaje,
  });
  if (error) {
    // No relanzamos: un fallo al loguear no debería tapar el resultado real
    // del sync. Lo dejamos en consola para diagnóstico desde Render.
    console.error(`No se pudo registrar sync_log para ${usuarioId}:`, error.message);
  }
}

// Sube una fila scrapeada a Supabase vía sync_upsert_expediente (resuelve el
// upsert contra el índice único parcial correcto, individual o grupal —
// ver comentario en supabase/extensiones.sql). Con el resultado, replica el
// criterio de la vieja procesarFila(): inserta una revisión si es alta
// nueva o si cambió estado/buzón.
async function procesarFila(fila, buzon, usuarioId, numerosVistos) {
  numerosVistos.add(fila.numero);

  const { data, error } = await supabaseAdmin.rpc("sync_upsert_expediente", {
    p_usuario_id: usuarioId,
    p_buzon: buzon,
    p_numero: fila.numero,
    p_caratula: fila.descripcion ?? null,
    p_fecha: fila.fecha ?? null,
    p_estado: fila.estado ?? null,
    p_codigo_tramite: fila.codigoTramite ?? null,
    p_motivo: fila.motivo ?? null,
    p_usuario_anterior: fila.usuarioAnterior ?? null,
  });

  if (error) {
    throw new Error(
      `sync_upsert_expediente falló para expediente ${fila.numero}: ${error.message}`
    );
  }

  const resultado = Array.isArray(data) ? data[0] : data;
  const { expediente_id, es_nuevo, estado_anterior, buzon_anterior } = resultado;

  let observacion = null;
  if (es_nuevo) {
    observacion = `Nuevo en el buzón ${buzon}. Estado: ${fila.estado ?? "sin estado"}.`;
  } else if (estado_anterior !== fila.estado || buzon_anterior !== buzon) {
    observacion =
      `Cambio de estado: "${estado_anterior ?? "—"}" (buzón ${buzon_anterior ?? "—"}) ` +
      `→ "${fila.estado ?? "—"}" (buzón ${buzon}).`;
  }

  if (observacion) {
    const { error: errorRevision } = await supabaseAdmin
      .from("revisiones")
      .insert({ expediente_id, observacion });
    if (errorRevision) {
      throw new Error(
        `No se pudo insertar revisión para expediente ${fila.numero}: ${errorRevision.message}`
      );
    }
  }
}

// Compara lo que se acaba de leer de GDE contra lo que hay en Supabase y
// aplica altas, cambios de estado y "salidas de buzón" (heurística para
// tramitado/resuelto: si un expediente que veníamos viendo en un buzón deja
// de aparecer, es que se movió/tramitó/resolvió en GDE). Secuencial (no
// Promise.all) para no bombardear Supabase ni perder el orden de
// numerosVistos.
async function aplicarSincronizacion(individual, grupal, usuarioId) {
  const numerosVistos = new Set();

  for (const fila of individual) {
    await procesarFila(fila, "individual", usuarioId, numerosVistos);
  }
  for (const fila of grupal) {
    await procesarFila(fila, "grupal", usuarioId, numerosVistos);
  }

  // sync_marcar_fuera_de_buzon ya inserta ella misma la revisión de "fuera
  // de buzón" para cada expediente que marca — no hace falta hacer nada más
  // con lo que devuelve.
  const { error } = await supabaseAdmin.rpc("sync_marcar_fuera_de_buzon", {
    p_usuario_id: usuarioId,
    p_numeros_vistos: Array.from(numerosVistos),
  });
  if (error) {
    throw new Error(`sync_marcar_fuera_de_buzon falló: ${error.message}`);
  }
}

const LOGOUT_URL = "https://cas.gde.gob.ar/acceso/logout";

// Best-effort: intenta cerrar la sesión en GDE al terminar (éxito o error)
// para no dejar un ticket de CAS colgado del lado del servidor que bloquee
// el próximo login con "Usted ya ha ingresado a la aplicación" (visto en
// producción: incluso corridas exitosas dejaban una sesión viva que hacía
// fallar el intento siguiente, propio o de otro usuario, durante bastante
// rato). URL no confirmada contra un botón "Salir" real (no se encontró uno
// visible en el Escritorio Único) — sigue la convención estándar de CAS
// (mismo host/path base que LOGIN_URL). Nunca debe romper el sync si falla.
async function cerrarSesion(page) {
  try {
    await page.goto(LOGOUT_URL, { waitUntil: "domcontentloaded", timeout: 10000 });
  } catch {
    // best-effort: si la URL no es la correcta o falla, no hacemos nada más.
  }
}

// Corre la sincronización completa para un usuario puntual: login en GDE
// con SUS credenciales, scraping de ambos buzones, y volcado a Supabase.
// usuarioId: uuid de auth.users. credenciales: { gdeUsuario, gdePass }.
export async function runSync(usuarioId, credenciales) {
  if (!usuarioId) {
    throw new Error("runSync requiere usuarioId.");
  }
  const headless = process.env.GDE_SYNC_HEADLESS !== "false";
  const browser = await chromium.launch({ headless });
  let page;
  try {
    page = await browser.newPage();
    await login(page, credenciales);
    const { individual, grupal } = await scrapeBuzones(page);
    await aplicarSincronizacion(individual, grupal, usuarioId);
    await registrarLog(
      usuarioId,
      true,
      `individual=${individual.length} grupal=${grupal.length}`
    );
    return { individual: individual.length, grupal: grupal.length };
  } catch (err) {
    await registrarLog(usuarioId, false, err.message);
    throw err;
  } finally {
    if (page) {
      await cerrarSesion(page);
    }
    await browser.close();
  }
}

import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";
import { db } from "./database.js";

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
async function login(page) {
  const { GDE_USER, GDE_PASS } = process.env;
  if (!GDE_USER || !GDE_PASS) {
    throw new Error(
      "Faltan GDE_USER / GDE_PASS. Cargalas en backend/.env (ver .env.example)."
    );
  }

  let ultimoError;

  for (let intento = 1; intento <= INTENTOS_LOGIN; intento++) {
    await page.goto(LOGIN_URL, { waitUntil: "domcontentloaded" });

    const campoUsuario = page.locator('input[placeholder="Usuario/Cuil/Cuit"]');
    const campoPassword = page.locator('input[placeholder="Contraseña"]');
    await campoUsuario.fill(GDE_USER);
    await campoPassword.fill(GDE_PASS);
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

function registrarLog(ok, mensaje) {
  db.prepare("INSERT INTO sync_log (fecha, ok, mensaje) VALUES (?, ?, ?)").run(
    new Date().toISOString(),
    ok ? 1 : 0,
    mensaje
  );
}

// Compara lo que se acaba de leer de GDE contra lo que hay en la base y
// aplica altas, cambios de estado y "salidas de buzón" (heurística para
// tramitado/resuelto: si un expediente que veníamos viendo en un buzón deja
// de aparecer, es que se movió/tramitó/resolvió en GDE).
function aplicarSincronizacion(individual, grupal) {
  const ahora = new Date().toISOString();
  const numerosVistos = new Set();

  const upsert = db.prepare(`
    INSERT INTO expedientes
      (numero, caratula, fecha, estado, buzon, codigo_tramite, motivo, usuario_anterior, visto, actualizado_en)
    VALUES
      (@numero, @descripcion, @fecha, @estado, @buzon, @codigoTramite, @motivo, @usuarioAnterior, 0, @actualizado_en)
    ON CONFLICT(numero) DO UPDATE SET
      caratula = excluded.caratula,
      fecha = excluded.fecha,
      estado = excluded.estado,
      buzon = excluded.buzon,
      codigo_tramite = excluded.codigo_tramite,
      motivo = excluded.motivo,
      usuario_anterior = excluded.usuario_anterior,
      actualizado_en = excluded.actualizado_en
  `);
  const buscarPorNumero = db.prepare(
    "SELECT * FROM expedientes WHERE numero = ?"
  );
  const insertarRevision = db.prepare(
    "INSERT INTO revisiones (expediente_id, observacion, fecha) VALUES (?, ?, ?)"
  );
  const marcarFueraDeBuzon = db.prepare(
    "UPDATE expedientes SET buzon = NULL, actualizado_en = ? WHERE numero = ?"
  );

  const procesarFila = (fila, buzon) => {
    numerosVistos.add(fila.numero);
    const existente = buscarPorNumero.get(fila.numero);

    upsert.run({
      numero: fila.numero,
      descripcion: fila.descripcion ?? null,
      fecha: fila.fecha ?? null,
      estado: fila.estado ?? null,
      buzon,
      codigoTramite: fila.codigoTramite ?? null,
      motivo: fila.motivo ?? null,
      usuarioAnterior: fila.usuarioAnterior ?? null,
      actualizado_en: ahora,
    });

    if (!existente) {
      const nuevo = buscarPorNumero.get(fila.numero);
      insertarRevision.run(
        nuevo.id,
        `Nuevo en el buzón ${buzon}. Estado: ${fila.estado ?? "sin estado"}.`,
        ahora
      );
    } else if (existente.estado !== fila.estado || existente.buzon !== buzon) {
      insertarRevision.run(
        existente.id,
        `Cambio de estado: "${existente.estado ?? "—"}" (buzón ${
          existente.buzon ?? "—"
        }) → "${fila.estado ?? "—"}" (buzón ${buzon}).`,
        ahora
      );
    }
  };

  const transaccion = db.transaction(() => {
    individual.forEach((fila) => procesarFila(fila, "individual"));
    grupal.forEach((fila) => procesarFila(fila, "grupal"));

    const enAlgunBuzon = db
      .prepare("SELECT id, numero FROM expedientes WHERE buzon IS NOT NULL")
      .all();

    for (const exp of enAlgunBuzon) {
      if (!numerosVistos.has(exp.numero)) {
        marcarFueraDeBuzon.run(ahora, exp.numero);
        insertarRevision.run(
          exp.id,
          "Ya no figura en ningún buzón de GDE: probablemente se tramitó, se pasó a otro usuario o se resolvió. Revisar en GDE para confirmar cómo.",
          ahora
        );
      }
    }
  });

  transaccion();
}

export async function runSync() {
  const headless = process.env.GDE_SYNC_HEADLESS !== "false";
  const browser = await chromium.launch({ headless });
  try {
    const page = await browser.newPage();
    await login(page);
    const { individual, grupal } = await scrapeBuzones(page);
    aplicarSincronizacion(individual, grupal);
    registrarLog(
      true,
      `individual=${individual.length} grupal=${grupal.length}`
    );
    return { individual: individual.length, grupal: grupal.length };
  } catch (err) {
    registrarLog(false, err.message);
    throw err;
  } finally {
    await browser.close();
  }
}

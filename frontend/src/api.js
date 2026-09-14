import { supabase } from "./supabaseClient";

// El backend Express ya no sirve datos: expedientes/revisiones/observaciones
// se leen y escriben directo contra Supabase (ver funciones de abajo). Sólo
// quedan dos rutas HTTP acá, las que necesitan privilegios que el cliente no
// tiene (service_role, Playwright): disparar una sincronización on-demand y
// cargar las credenciales de GDE del usuario.
export const API_BASE = process.env.REACT_APP_API_URL || "http://localhost:4004";

async function obtenerToken() {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

function lanzarSiError(error) {
  if (error) throw new Error(error.message);
}

// ---------------------------------------------------------------------------
// Expedientes
// ---------------------------------------------------------------------------

export async function fetchExpedientes() {
  // expedientes_resumen ya trae observaciones_cantidad / ultima_observacion_*
  // resueltas server-side (ver supabase/extensiones.sql). RLS limita el
  // resultado a las filas grupales + las individuales del usuario logueado.
  // "fecha" es el texto que manda GDE en formato AAAA-MM-DD HH:mm:ss (ver
  // formatearFecha en ExpedientesTable.jsx), así que ordena bien como texto
  // y replica el orden "más reciente primero" que usa GDE — sin este order,
  // Postgres devuelve las filas en el orden físico que le resulte más
  // cómodo, que no tiene por qué coincidir con el de GDE.
  const { data, error } = await supabase
    .from("expedientes_resumen")
    .select("*")
    .order("fecha", { ascending: false });
  lanzarSiError(error);
  return data || [];
}

export async function fetchNoVistos() {
  const { data, error } = await supabase.rpc("no_vistos");
  lanzarSiError(error);
  return data || { individual: 0, grupal: 0, total: 0 };
}

// buzon es opcional: si se pasa, sólo marca como vistos los de ese buzón. Sin
// argumento marca todo lo visible para el usuario (propio + grupal), que es
// el comportamiento que tenía POST /notificaciones/marcar-vistos.
export async function marcarVistos(buzon) {
  let query = supabase.from("expedientes").update({ visto: true }).eq("visto", false);
  if (buzon) query = query.eq("buzon", buzon);
  const { error } = await query;
  lanzarSiError(error);
}

export async function toggleRevisado(id, revisado) {
  const { error } = await supabase.from("expedientes").update({ revisado }).eq("id", id);
  lanzarSiError(error);
}

export async function toggleRevisadoMasivo(ids, revisado) {
  const { error } = await supabase.from("expedientes").update({ revisado }).in("id", ids);
  lanzarSiError(error);
}

export async function guardarTramitadoPor(id, valor) {
  const { error } = await supabase
    .from("expedientes")
    .update({ tramitado_por: valor })
    .eq("id", id);
  lanzarSiError(error);
}

// ---------------------------------------------------------------------------
// Revisiones (log automático de la sincronización, sólo lectura)
// ---------------------------------------------------------------------------

export async function fetchRevisiones() {
  const { data, error } = await supabase
    .from("revisiones")
    .select("*, expedientes(numero, caratula)")
    .order("id", { ascending: false })
    .limit(200);
  lanzarSiError(error);
  // Aplanamos el join a mano para que el componente no dependa del shape
  // anidado que devuelve Supabase (mismo shape plano que mandaba el backend viejo).
  return (data || []).map((rev) => ({
    ...rev,
    expediente_numero: rev.expedientes?.numero ?? null,
    expediente_caratula: rev.expedientes?.caratula ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Observaciones
// ---------------------------------------------------------------------------

const SELECT_OBSERVACION = "*, perfiles(nombre, email)";

function mapObservacion(obs) {
  if (!obs) return obs;
  return { ...obs, usuario: obs.perfiles?.nombre || obs.perfiles?.email || null };
}

export async function fetchObservaciones(expedienteId) {
  const { data, error } = await supabase
    .from("observaciones")
    .select(SELECT_OBSERVACION)
    .eq("expediente_id", expedienteId)
    .order("fecha", { ascending: false });
  lanzarSiError(error);
  return (data || []).map(mapObservacion);
}

export async function crearObservacion(expedienteId, texto, usuarioId) {
  const { data, error } = await supabase
    .from("observaciones")
    .insert({ expediente_id: expedienteId, texto, usuario_id: usuarioId })
    .select(SELECT_OBSERVACION)
    .single();
  lanzarSiError(error);
  return mapObservacion(data);
}

export async function editarObservacion(id, texto) {
  const { data, error } = await supabase
    .from("observaciones")
    .update({ texto, editado_en: new Date().toISOString() })
    .eq("id", id)
    .select(SELECT_OBSERVACION)
    .single();
  lanzarSiError(error);
  return mapObservacion(data);
}

export async function borrarObservacion(id) {
  const { error } = await supabase.from("observaciones").delete().eq("id", id);
  lanzarSiError(error);
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

export async function fetchUltimoSync() {
  const { data, error } = await supabase
    .from("sync_log")
    .select("*")
    .order("fecha", { ascending: false })
    .limit(1);
  lanzarSiError(error);
  return data?.[0] || null;
}

// Único llamado HTTP para arrancar el sync: necesita service_role/Playwright
// del lado del backend, así que no se puede hacer directo desde el cliente.
export async function ejecutarSyncAhora() {
  const token = await obtenerToken();
  const res = await fetch(`${API_BASE}/sync/ejecutar`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const cuerpo = await res.json().catch(() => null);
    throw new Error(cuerpo?.error || `El servidor respondió ${res.status}`);
  }
  return res.json().catch(() => null);
}

// ---------------------------------------------------------------------------
// Credenciales de GDE (nunca legibles desde el cliente, ver ConfigGDE.jsx)
// ---------------------------------------------------------------------------

export async function tengoCredencialesGDE() {
  const { data, error } = await supabase.rpc("tengo_credenciales_gde");
  lanzarSiError(error);
  return !!data;
}

export async function guardarCredencialesGDE(gdeUsuario, gdePass) {
  const token = await obtenerToken();
  const res = await fetch(`${API_BASE}/gde-credenciales`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ gdeUsuario, gdePass }),
  });
  if (!res.ok) {
    const cuerpo = await res.json().catch(() => null);
    throw new Error(cuerpo?.error || `El servidor respondió ${res.status}`);
  }
  return res.json().catch(() => null);
}

import "dotenv/config";
import { supabaseAdmin } from "./supabaseAdmin.js";

// Clave simétrica de cifrado para gde_credenciales.gde_pass_enc (pgcrypto,
// pgp_sym_encrypt/decrypt). Vive SOLO acá (env var del backend), nunca en
// Postgres — ver supabase/schema.sql para el porqué de este diseño.
const { GDE_CRED_ENC_KEY } = process.env;

function requireClave() {
  if (!GDE_CRED_ENC_KEY) {
    throw new Error(
      "Falta GDE_CRED_ENC_KEY. Cargala en backend/.env (ver .env.example para cómo generarla)."
    );
  }
  return GDE_CRED_ENC_KEY;
}

// Guarda/actualiza las credenciales de GDE de un usuario (cifradas en
// Postgres). Llama al RPC guardar_credencial_gde, que solo puede ejecutar
// service_role (ver revoke/grant en schema.sql).
export async function guardarCredencialGDE(usuarioId, gdeUsuario, gdePass) {
  const { error } = await supabaseAdmin.rpc("guardar_credencial_gde", {
    p_usuario_id: usuarioId,
    p_gde_usuario: gdeUsuario,
    p_gde_pass: gdePass,
    p_clave: requireClave(),
  });
  if (error) {
    throw new Error(`No se pudo guardar la credencial de GDE: ${error.message}`);
  }
}

// Lee y descifra las credenciales de GDE de un usuario. Devuelve
// { gdeUsuario, gdePass } o null si el usuario no cargó credenciales (o las
// desactivó). Llama al RPC leer_credencial_gde, también solo service_role.
export async function leerCredencialGDE(usuarioId) {
  const { data, error } = await supabaseAdmin.rpc("leer_credencial_gde", {
    p_usuario_id: usuarioId,
    p_clave: requireClave(),
  });
  if (error) {
    throw new Error(`No se pudo leer la credencial de GDE: ${error.message}`);
  }
  // El RPC es `returns table(...)`, así que supabase-js siempre devuelve un
  // array (vacío si no hay fila para ese usuario_id).
  const fila = Array.isArray(data) ? data[0] : data;
  if (!fila || !fila.gde_usuario) return null;
  return { gdeUsuario: fila.gde_usuario, gdePass: fila.gde_pass };
}

// Lista los usuario_id con credenciales de GDE activas, para que el cron
// sepa a quiénes sincronizar. Select directo (bypassea RLS vía
// supabaseAdmin) — no hace falta un RPC porque nunca toca gde_pass_enc.
export async function listarUsuariosConCredencialesActivas() {
  const { data, error } = await supabaseAdmin
    .from("gde_credenciales")
    .select("usuario_id")
    .eq("activo", true);
  if (error) {
    throw new Error(`No se pudo listar usuarios con credenciales activas: ${error.message}`);
  }
  return (data || []).map((fila) => fila.usuario_id);
}

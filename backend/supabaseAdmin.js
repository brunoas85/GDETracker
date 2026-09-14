import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error(
    "Faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. Cargalas en backend/.env (ver .env.example)."
  );
}

// Cliente con la service_role key: bypassea RLS. Es el único cliente que
// escribe en Supabase (expedientes, revisiones, sync_log, gde_credenciales
// vía los RPC de gdeCredenciales.js). NUNCA exponer esta key al frontend.
export const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

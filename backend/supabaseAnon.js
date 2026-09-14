import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_ANON_KEY } = process.env;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error(
    "Faltan SUPABASE_URL / SUPABASE_ANON_KEY. Cargalas en backend/.env (ver .env.example)."
  );
}

// Cliente con la anon key, usado únicamente para validar el JWT que manda el
// frontend (supabase.auth.getUser(token)) en el middleware requireAuth de
// server.js. Nunca se usa para leer/escribir datos (eso lo hace
// supabaseAdmin, con service_role).
export const supabaseAnon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

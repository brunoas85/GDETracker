import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
const supabaseAnonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // No tiramos una excepción para no romper el build/preview antes de que
  // exista frontend/.env — pero sin esto nada de auth ni de datos funciona.
  // eslint-disable-next-line no-console
  console.error(
    "Faltan REACT_APP_SUPABASE_URL / REACT_APP_SUPABASE_ANON_KEY. " +
      "Copiá frontend/.env.example a frontend/.env y completá los valores del proyecto Supabase."
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

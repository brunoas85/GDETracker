import "dotenv/config";
import { runSync } from "../gdeSync.js";

// Ejecuta la sincronización una vez, de forma manual, para un usuario
// puntual — para probarla antes de activar el cron o de que ese usuario
// cargue sus credenciales desde la app. Uso: npm run sync:test (desde
// backend/), con estas vars en backend/.env:
//   SYNC_TEST_USUARIO_ID  -> uuid real de auth.users (Supabase) a sincronizar
//   GDE_USER / GDE_PASS   -> credenciales de GDE de ese usuario
const usuarioId = process.env.SYNC_TEST_USUARIO_ID;
const gdeUsuario = process.env.GDE_USER;
const gdePass = process.env.GDE_PASS;

if (!usuarioId) {
  console.error(
    "Falta SYNC_TEST_USUARIO_ID en backend/.env (uuid de un usuario real de Supabase)."
  );
  process.exit(1);
}
if (!gdeUsuario || !gdePass) {
  console.error("Faltan GDE_USER / GDE_PASS en backend/.env.");
  process.exit(1);
}

runSync(usuarioId, { gdeUsuario, gdePass })
  .then((resultado) => {
    console.log("Sincronización OK:", resultado);
    process.exit(0);
  })
  .catch((err) => {
    console.error("Sincronización falló:", err);
    process.exit(1);
  });

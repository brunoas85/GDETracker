import "dotenv/config";
import { runSync } from "../gdeSync.js";

// Ejecuta la sincronización una vez, de forma manual, para probarla antes de
// activar el cron. Uso: npm run sync:test (desde backend/).
runSync()
  .then((resultado) => {
    console.log("Sincronización OK:", resultado);
    process.exit(0);
  })
  .catch((err) => {
    console.error("Sincronización falló:", err);
    process.exit(1);
  });

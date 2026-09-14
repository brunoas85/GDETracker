import { useEffect, useState } from "react";
import { guardarCredencialesGDE, tengoCredencialesGDE } from "../api";

export default function ConfigGDE() {
  const [gdeUsuario, setGdeUsuario] = useState("");
  const [gdePass, setGdePass] = useState("");
  // null = todavía no sabemos (cargando); true/false una vez que respondió el RPC.
  const [tieneCredenciales, setTieneCredenciales] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [mensaje, setMensaje] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    tengoCredencialesGDE()
      .then(setTieneCredenciales)
      .catch(() => setTieneCredenciales(null));
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setGuardando(true);
    setMensaje(null);
    setError(null);
    try {
      await guardarCredencialesGDE(gdeUsuario, gdePass);
      setMensaje("Credenciales guardadas.");
      setTieneCredenciales(true);
      setGdePass("");
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      <h2 className="mb-2 text-2xl font-bold text-gray-900">Configuración de GDE</h2>
      <p className="mb-6 text-sm text-gray-500">
        Usuario y contraseña que usa la sincronización automática para entrar a GDE en
        tu nombre. Se guardan cifrados: ni siquiera vos podés volver a leer la
        contraseña una vez guardada, solo el backend puede usarla para sincronizar.
      </p>

      {tieneCredenciales === false && (
        <p className="mb-4 rounded-md bg-yellow-50 px-4 py-3 text-sm text-yellow-800">
          Todavía no cargaste tus credenciales de GDE — la sincronización no va a
          funcionar para tu usuario hasta que completes el formulario.
        </p>
      )}
      {tieneCredenciales === true && (
        <p className="mb-4 rounded-md bg-green-50 px-4 py-3 text-sm text-green-800">
          Ya tenés credenciales de GDE cargadas. Completá el formulario sólo si
          necesitás actualizarlas (por ejemplo, si cambiaste tu contraseña en GDE).
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div>
          <label className="mb-1 block text-sm text-gray-600">Usuario de GDE</label>
          <input
            type="text"
            required
            autoComplete="off"
            value={gdeUsuario}
            onChange={(e) => setGdeUsuario(e.target.value)}
            className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-sm text-gray-600">Contraseña de GDE</label>
          <input
            type="password"
            required
            autoComplete="new-password"
            value={gdePass}
            onChange={(e) => setGdePass(e.target.value)}
            className="w-full rounded border border-gray-300 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
          />
        </div>

        {error && (
          <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        )}
        {mensaje && (
          <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">{mensaje}</p>
        )}

        <button
          type="submit"
          disabled={guardando}
          className="mt-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {guardando ? "Guardando…" : "Guardar credenciales"}
        </button>
      </form>
    </div>
  );
}

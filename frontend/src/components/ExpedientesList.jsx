import { useEffect, useState } from "react";
import {
  fetchExpedientes,
  marcarVistos,
  ejecutarSyncAhora,
  fetchUltimoSync,
  toggleRevisado,
  toggleRevisadoMasivo,
  guardarTramitadoPor,
} from "../api";
import ExpedientesTable from "./ExpedientesTable";

const TIMEOUT_SYNC_MS = 90000;
const INTERVALO_POLL_MS = 2500;

export default function ExpedientesList() {
  const [expedientes, setExpedientes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState("individual");
  const [sincronizando, setSincronizando] = useState(false);
  const [mensajeSync, setMensajeSync] = useState(null);

  const cargarExpedientes = async () => {
    const data = await fetchExpedientes();
    setExpedientes(data);
    // Al ver la lista, dejan de contar como "no vistos" para el badge del Navbar.
    marcarVistos().catch(() => {});
  };

  useEffect(() => {
    cargarExpedientes()
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSincronizar = async () => {
    setSincronizando(true);
    setMensajeSync(null);
    try {
      const previo = await fetchUltimoSync().catch(() => null);
      await ejecutarSyncAhora();

      const idPrevio = previo?.id ?? null;
      const limite = Date.now() + TIMEOUT_SYNC_MS;
      let terminado = false;

      while (Date.now() < limite && !terminado) {
        await new Promise((resolve) => setTimeout(resolve, INTERVALO_POLL_MS));
        const actual = await fetchUltimoSync().catch(() => null);
        if (actual && actual.id !== idPrevio) {
          terminado = true;
          if (actual.ok) {
            await cargarExpedientes();
            setMensajeSync("Sincronización completa.");
          } else {
            setMensajeSync(`La sincronización falló: ${actual.mensaje}`);
          }
        }
      }

      if (!terminado) {
        setMensajeSync("Sigue sincronizando en segundo plano, puede tardar un poco más.");
      }
    } catch (err) {
      setMensajeSync(err.message || "No se pudo iniciar la sincronización.");
    } finally {
      setSincronizando(false);
    }
  };

  const handleToggleRevisado = (id, revisado) => {
    setExpedientes((prev) =>
      prev.map((exp) => (exp.id === id ? { ...exp, revisado } : exp))
    );
    toggleRevisado(id, revisado).catch(() => {
      // si falla, revertimos el cambio optimista
      setExpedientes((prev) =>
        prev.map((exp) => (exp.id === id ? { ...exp, revisado: !revisado } : exp))
      );
    });
  };

  const handleToggleRevisadoMasivo = (ids, revisado) => {
    setExpedientes((prev) =>
      prev.map((exp) => (ids.includes(exp.id) ? { ...exp, revisado } : exp))
    );
    toggleRevisadoMasivo(ids, revisado).catch(() => {
      // si falla, revertimos el cambio optimista
      setExpedientes((prev) =>
        prev.map((exp) => (ids.includes(exp.id) ? { ...exp, revisado: !revisado } : exp))
      );
    });
  };

  const handleGuardarTramitadoPor = (id, tramitado_por) => {
    setExpedientes((prev) =>
      prev.map((exp) => (exp.id === id ? { ...exp, tramitado_por } : exp))
    );
    guardarTramitadoPor(id, tramitado_por).catch(() => {
      setMensajeSync("No se pudo guardar quién lo tramitó, probá de nuevo.");
    });
  };

  const botonSincronizar = (
    <div className="mb-4 flex items-center gap-3">
      <button
        onClick={handleSincronizar}
        disabled={sincronizando}
        className="rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {sincronizando ? "Sincronizando…" : "Sincronizar ahora"}
      </button>
      {mensajeSync && <span className="text-sm text-gray-600">{mensajeSync}</span>}
    </div>
  );

  if (loading) {
    return <p className="text-gray-500">Cargando expedientes…</p>;
  }

  if (error) {
    return (
      <>
        {botonSincronizar}
        <p className="rounded-md bg-red-50 px-4 py-3 text-red-700">
          No se pudo conectar con Supabase: {error}
        </p>
      </>
    );
  }

  if (expedientes.length === 0) {
    return (
      <>
        {botonSincronizar}
        <p className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-gray-500">
          No hay expedientes cargados todavía.
        </p>
      </>
    );
  }

  const individuales = expedientes.filter((e) => e.buzon === "individual");
  const grupales = expedientes.filter((e) => e.buzon === "grupal");
  const otros = expedientes.filter((e) => e.buzon !== "individual" && e.buzon !== "grupal");

  const tabs = [
    { key: "individual", label: "Buzón individual", cantidad: individuales.length, lista: individuales },
    { key: "grupal", label: "Buzón grupal", cantidad: grupales.length, lista: grupales },
  ];
  if (otros.length > 0) {
    tabs.push({ key: "otros", label: "Tramitado", cantidad: otros.length, lista: otros });
  }

  const activa = tabs.find((t) => t.key === tab) ?? tabs[0];

  return (
    <div>
      {botonSincronizar}

      <div className="mb-4 flex flex-wrap gap-2 border-b border-gray-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              activa.key === t.key
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            {t.label} ({t.cantidad})
          </button>
        ))}
      </div>

      <ExpedientesTable
        expedientes={activa.lista}
        onToggleRevisado={handleToggleRevisado}
        onToggleRevisadoMasivo={handleToggleRevisadoMasivo}
        onGuardarTramitadoPor={handleGuardarTramitadoPor}
        mostrarTramitadoPor={activa.key === "otros"}
      />
    </div>
  );
}

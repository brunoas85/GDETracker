import { useEffect, useState } from "react";
import { API_BASE } from "../api";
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

  const cargarExpedientes = () =>
    fetch(`${API_BASE}/expedientes`)
      .then((res) => {
        if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
        return res.json();
      })
      .then((data) => {
        setExpedientes(data);
        // Al ver la lista, dejan de contar como "no vistos" para el badge del Navbar.
        fetch(`${API_BASE}/notificaciones/marcar-vistos`, { method: "POST" }).catch(() => {});
      });

  useEffect(() => {
    cargarExpedientes()
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const handleSincronizar = async () => {
    setSincronizando(true);
    setMensajeSync(null);
    try {
      const estadoPrevio = await fetch(`${API_BASE}/sync/estado`).then((res) =>
        res.ok ? res.json() : null
      );
      await fetch(`${API_BASE}/sync/ejecutar`, { method: "POST" });

      const idPrevio = estadoPrevio?.id ?? null;
      const limite = Date.now() + TIMEOUT_SYNC_MS;
      let terminado = false;

      while (Date.now() < limite && !terminado) {
        await new Promise((resolve) => setTimeout(resolve, INTERVALO_POLL_MS));
        const actual = await fetch(`${API_BASE}/sync/estado`).then((res) =>
          res.ok ? res.json() : null
        );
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
    } catch {
      setMensajeSync("No se pudo iniciar la sincronización.");
    } finally {
      setSincronizando(false);
    }
  };

  const handleToggleRevisado = (id, revisado) => {
    setExpedientes((prev) =>
      prev.map((exp) => (exp.id === id ? { ...exp, revisado: revisado ? 1 : 0 } : exp))
    );
    fetch(`${API_BASE}/expedientes/${id}/revisado`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revisado }),
    }).catch(() => {
      // si falla, revertimos el cambio optimista
      setExpedientes((prev) =>
        prev.map((exp) => (exp.id === id ? { ...exp, revisado: revisado ? 0 : 1 } : exp))
      );
    });
  };

  const handleToggleRevisadoMasivo = (ids, revisado) => {
    setExpedientes((prev) =>
      prev.map((exp) => (ids.includes(exp.id) ? { ...exp, revisado: revisado ? 1 : 0 } : exp))
    );
    fetch(`${API_BASE}/expedientes/revisado-masivo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, revisado }),
    }).catch(() => {
      // si falla, revertimos el cambio optimista
      setExpedientes((prev) =>
        prev.map((exp) => (ids.includes(exp.id) ? { ...exp, revisado: revisado ? 0 : 1 } : exp))
      );
    });
  };

  const handleGuardarTramitadoPor = (id, tramitado_por) => {
    setExpedientes((prev) =>
      prev.map((exp) => (exp.id === id ? { ...exp, tramitado_por } : exp))
    );
    fetch(`${API_BASE}/expedientes/${id}/tramitado-por`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tramitado_por }),
    }).catch(() => {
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
          No se pudo conectar con el backend: {error}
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

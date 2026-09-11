import { useEffect, useState } from "react";
import { API_BASE } from "../api";

function formatearFechaHora(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

export default function RevisionesList() {
  const [revisiones, setRevisiones] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetch(`${API_BASE}/revisiones`)
      .then((res) => {
        if (!res.ok) throw new Error(`El servidor respondió ${res.status}`);
        return res.json();
      })
      .then(setRevisiones)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <p className="text-gray-500">Cargando revisiones…</p>;
  }

  if (error) {
    return (
      <p className="rounded-md bg-red-50 px-4 py-3 text-red-700">
        No se pudo conectar con el backend: {error}
      </p>
    );
  }

  if (revisiones.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-gray-500">
        Todavía no hay nada en el registro — aparece acá apenas corra la
        primera sincronización con GDE.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white shadow-sm">
      {revisiones.map((rev) => (
        <li key={rev.id} className="px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="font-mono text-sm font-medium text-gray-900">
              {rev.expediente_numero || `Expediente #${rev.expediente_id}`}
            </span>
            <span className="text-xs text-gray-400">{formatearFechaHora(rev.fecha)}</span>
          </div>
          {rev.expediente_caratula && (
            <p className="text-xs text-gray-500">{rev.expediente_caratula}</p>
          )}
          {rev.observacion && (
            <p className="mt-1 text-sm text-gray-700">{rev.observacion}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

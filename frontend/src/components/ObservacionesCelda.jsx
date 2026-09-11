import { useEffect, useState } from "react";
import { API_BASE } from "../api";
import { guardarUsuario, obtenerUsuarioGuardado } from "../usuario";

function formatearFechaHora(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

function FilaObservacion({ obs, onEditar, onBorrar }) {
  const [editando, setEditando] = useState(false);
  const [confirmandoBorrado, setConfirmandoBorrado] = useState(false);
  const [texto, setTexto] = useState(obs.texto);

  const guardar = () => {
    if (!texto.trim()) return;
    onEditar(obs.id, texto.trim()).then(() => setEditando(false));
  };

  if (editando) {
    return (
      <div className="rounded-md border border-blue-200 bg-blue-50 p-2">
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={2}
          autoFocus
          className="w-full rounded border border-gray-300 p-1.5 text-sm focus:border-blue-400 focus:outline-none"
        />
        <div className="mt-1.5 flex gap-3">
          <button onClick={guardar} className="text-xs font-medium text-blue-700 hover:underline">
            Guardar
          </button>
          <button
            onClick={() => {
              setTexto(obs.texto);
              setEditando(false);
            }}
            className="text-xs text-gray-500 hover:underline"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-gray-200 bg-gray-50 p-2">
      <p className="whitespace-pre-wrap text-sm text-gray-800">{obs.texto}</p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
        <span>
          {obs.usuario || "Sin usuario"} · {formatearFechaHora(obs.fecha)}
          {obs.editado_en && " (editado)"}
        </span>
        {confirmandoBorrado ? (
          <span className="flex gap-2">
            <button
              onClick={() => onBorrar(obs.id)}
              className="font-medium text-red-700 hover:underline"
            >
              Confirmar borrado
            </button>
            <button onClick={() => setConfirmandoBorrado(false)} className="hover:underline">
              Cancelar
            </button>
          </span>
        ) : (
          <span className="flex gap-3">
            <button onClick={() => setEditando(true)} className="hover:underline">
              Editar
            </button>
            <button
              onClick={() => setConfirmandoBorrado(true)}
              className="text-red-600 hover:underline"
            >
              Borrar
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

export default function ObservacionesCelda({
  expedienteId,
  cantidadInicial = 0,
  previewInicial = null,
}) {
  const [abierto, setAbierto] = useState(false);
  // null = todavía no se cargó la lista real (mostramos el resumen que ya
  // vino con el expediente); una vez se abre el modal, pasa a ser la fuente
  // de verdad para que agregar/editar/borrar se refleje al toque en la fila.
  const [observaciones, setObservaciones] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [nuevoTexto, setNuevoTexto] = useState("");
  const [usuario, setUsuario] = useState(obtenerUsuarioGuardado());

  useEffect(() => {
    if (!abierto) return;
    setCargando(true);
    fetch(`${API_BASE}/expedientes/${expedienteId}/observaciones`)
      .then((res) => (res.ok ? res.json() : []))
      .then(setObservaciones)
      .finally(() => setCargando(false));
  }, [abierto, expedienteId]);

  const agregar = () => {
    if (!nuevoTexto.trim()) return;
    guardarUsuario(usuario);
    fetch(`${API_BASE}/expedientes/${expedienteId}/observaciones`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texto: nuevoTexto.trim(), usuario }),
    })
      .then((res) => res.json())
      .then((nueva) => {
        setObservaciones((prev) => [nueva, ...prev]);
        setNuevoTexto("");
      });
  };

  const editar = (id, texto) => {
    guardarUsuario(usuario);
    return fetch(`${API_BASE}/observaciones/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texto, usuario }),
    })
      .then((res) => res.json())
      .then((actualizada) => {
        setObservaciones((prev) => prev.map((o) => (o.id === id ? { ...o, ...actualizada } : o)));
      });
  };

  const borrar = (id) => {
    fetch(`${API_BASE}/observaciones/${id}`, { method: "DELETE" }).then(() => {
      setObservaciones((prev) => prev.filter((o) => o.id !== id));
    });
  };

  // Antes de abrir el modal mostramos el resumen que ya vino con el
  // expediente; una vez cargada la lista real, usamos esa (así un
  // agregar/editar/borrar se ve reflejado en la fila sin recargar la página).
  const cantidad = observaciones !== null ? observaciones.length : cantidadInicial;
  const preview = observaciones !== null ? observaciones[0]?.texto : previewInicial;

  return (
    <div>
      <button
        onClick={() => setAbierto(true)}
        className="rounded border border-gray-200 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50"
      >
        {cantidad > 0 ? `Observaciones (${cantidad})` : "Observaciones"}
      </button>
      {cantidad > 0 && preview && (
        <p className="mt-1 max-w-[16rem] truncate text-xs text-gray-500" title={preview}>
          {preview}
        </p>
      )}

      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4">
          <div className="max-h-[80vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-4 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-900">Observaciones</h3>
              <button
                onClick={() => setAbierto(false)}
                className="text-gray-400 hover:text-gray-600"
                aria-label="Cerrar"
              >
                ✕
              </button>
            </div>

            {cargando ? (
              <p className="text-sm text-gray-500">Cargando…</p>
            ) : !observaciones || observaciones.length === 0 ? (
              <p className="mb-3 text-sm text-gray-400">Todavía no hay observaciones.</p>
            ) : (
              <div className="mb-3 flex flex-col gap-2">
                {observaciones.map((obs) => (
                  <FilaObservacion key={obs.id} obs={obs} onEditar={editar} onBorrar={borrar} />
                ))}
              </div>
            )}

            <div className="border-t border-gray-100 pt-3">
              <input
                type="text"
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                placeholder="Tu nombre"
                className="mb-2 w-full rounded border border-gray-300 px-2 py-1.5 text-sm focus:border-blue-400 focus:outline-none"
              />
              <textarea
                value={nuevoTexto}
                onChange={(e) => setNuevoTexto(e.target.value)}
                placeholder="Nueva observación…"
                rows={2}
                className="w-full rounded border border-gray-300 px-2 py-1.5 text-sm focus:border-blue-400 focus:outline-none"
              />
              <button
                onClick={agregar}
                className="mt-2 rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-blue-700"
              >
                Agregar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import ObservacionesCelda from "./ObservacionesCelda";

// GDE ya manda la fecha en su propio horario, como texto "AAAA-MM-DD HH:mm:ss".
// Solo reordenamos los dígitos a DD/MM/AAAA — no convertimos huso horario.
function formatearFecha(fechaGde) {
  const match = (fechaGde || "").match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return fechaGde || "—";
  const [, anio, mes, dia, hora, min] = match;
  return `${dia}/${mes}/${anio} ${hora}:${min}`;
}

function EstadoBadge({ estado }) {
  const e = (estado || "").toLowerCase();
  let style = "bg-gray-100 text-gray-800";
  if (e.includes("tramit")) style = "bg-blue-100 text-blue-800";
  else if (e.includes("subsanaci")) style = "bg-yellow-100 text-yellow-800";

  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${style}`}>
      {estado || "sin estado"}
    </span>
  );
}

function CeldaTramitadoPor({ expediente, onGuardar }) {
  const [valor, setValor] = useState(expediente.tramitado_por || "");

  useEffect(() => {
    setValor(expediente.tramitado_por || "");
  }, [expediente.tramitado_por]);

  const guardar = () => {
    if (valor === (expediente.tramitado_por || "")) return;
    onGuardar(expediente.id, valor);
  };

  return (
    <input
      type="text"
      value={valor}
      onChange={(e) => setValor(e.target.value)}
      onBlur={guardar}
      placeholder="¿Quién lo tramitó?"
      className="w-full min-w-[10rem] rounded border border-gray-200 bg-white px-2 py-1 text-sm text-gray-700 placeholder:text-gray-400 focus:border-blue-400 focus:outline-none"
    />
  );
}

export default function ExpedientesTable({
  expedientes,
  onToggleRevisado,
  onToggleRevisadoMasivo,
  onGuardarTramitadoPor,
  mostrarTramitadoPor,
}) {
  if (expedientes.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-gray-300 px-4 py-8 text-center text-gray-500">
        No hay expedientes en este buzón.
      </p>
    );
  }

  const todosRevisados = expedientes.every((exp) => !!exp.revisado);

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 shadow-sm">
      <table className="min-w-full divide-y divide-gray-200">
        <thead className="bg-gray-50">
          <tr>
            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              Número
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              Carátula
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              Remitente
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              Fecha
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              Estado
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                  checked={todosRevisados}
                  onChange={(e) =>
                    onToggleRevisadoMasivo(
                      expedientes.map((exp) => exp.id),
                      e.target.checked
                    )
                  }
                />
                Revisado
              </label>
            </th>
            <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
              Observaciones
            </th>
            {mostrarTramitadoPor && (
              <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                Tramitado por
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 bg-white">
          {expedientes.map((exp) => (
            <tr key={exp.id} className="hover:bg-gray-50">
              <td className="px-4 py-3 font-mono text-sm text-gray-900">
                {exp.numero}
                {exp.visto === 0 && (
                  <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                    NUEVO
                  </span>
                )}
              </td>
              <td className="px-4 py-3 text-sm text-gray-700">{exp.caratula}</td>
              <td className="px-4 py-3 text-sm text-gray-700">
                {exp.usuario_anterior || "—"}
              </td>
              <td className="px-4 py-3 text-sm text-gray-500">{formatearFecha(exp.fecha)}</td>
              <td className="px-4 py-3">
                <EstadoBadge estado={exp.estado} />
              </td>
              <td className="px-4 py-3">
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    checked={!!exp.revisado}
                    onChange={(e) => onToggleRevisado(exp.id, e.target.checked)}
                  />
                  {exp.revisado ? "Revisado" : "No revisado"}
                </label>
              </td>
              <td className="px-4 py-3">
                <ObservacionesCelda
                  expedienteId={exp.id}
                  cantidadInicial={exp.observaciones_cantidad || 0}
                  previewInicial={
                    exp.ultima_observacion_usuario
                      ? `${exp.ultima_observacion_usuario}: ${exp.ultima_observacion_texto}`
                      : exp.ultima_observacion_texto
                  }
                />
              </td>
              {mostrarTramitadoPor && (
                <td className="px-4 py-3">
                  <CeldaTramitadoPor expediente={exp} onGuardar={onGuardarTramitadoPor} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

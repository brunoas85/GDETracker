import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { API_BASE } from "../api";

function useNoVistos() {
  const [noVistos, setNoVistos] = useState({ individual: 0, grupal: 0, total: 0 });

  useEffect(() => {
    let cancelado = false;

    const consultar = () => {
      fetch(`${API_BASE}/notificaciones/no-vistos`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && !cancelado) setNoVistos(data);
        })
        .catch(() => {});
    };

    consultar();
    const intervalo = setInterval(consultar, 30000);
    return () => {
      cancelado = true;
      clearInterval(intervalo);
    };
  }, []);

  return noVistos;
}

function useSyncEstado() {
  const [estado, setEstado] = useState(null);

  useEffect(() => {
    let cancelado = false;

    const consultar = () => {
      fetch(`${API_BASE}/sync/estado`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelado) setEstado(data);
        })
        .catch(() => {});
    };

    consultar();
    const intervalo = setInterval(consultar, 60000);
    return () => {
      cancelado = true;
      clearInterval(intervalo);
    };
  }, []);

  return estado;
}

function formatearHaceCuanto(fechaISO) {
  const minutos = Math.round((Date.now() - new Date(fechaISO).getTime()) / 60000);
  if (minutos < 1) return "hace instantes";
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  return `hace ${horas} h`;
}

// Con un sync programado cada 15 min, más de 25 sin noticias significa que
// algo se está cortando (login fallando en cadena, cron caído, etc.).
const MINUTOS_PARA_CONSIDERAR_DESACTUALIZADO = 25;

function EstadoSync() {
  const estado = useSyncEstado();
  if (!estado) return null;

  const minutos = (Date.now() - new Date(estado.fecha).getTime()) / 60000;
  const conProblema = !estado.ok || minutos > MINUTOS_PARA_CONSIDERAR_DESACTUALIZADO;

  return (
    <span
      title={estado.mensaje || ""}
      className={`hidden lg:inline text-xs ${
        conProblema ? "font-medium text-red-600" : "text-gray-400"
      }`}
    >
      {conProblema ? "⚠ Sync GDE desactualizada" : "Sync GDE"} · {formatearHaceCuanto(estado.fecha)}
    </span>
  );
}

export default function Navbar() {
  const noVistos = useNoVistos();

  return (
    <nav className="bg-white shadow-md fixed w-full top-0 left-0 z-50 border-t-4 border-blue-600">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between h-14 items-center">
          {/* Logo + Texto */}
          <div className="flex items-center space-x-2">
            <img
              src="/gdeLogo4.png"
              alt="logo"
              className="h-6 w-auto object-contain"
            />
            <span className="font-bold text-lg text-blue-800">GDE TRACKER</span>
          </div>

          <EstadoSync />

          {/* Links */}
          <div className="hidden md:flex space-x-6">
            <Link
              to="/"
              className="text-gray-700 hover:text-blue-600 transition-colors"
            >
              Inicio
            </Link>
            <Link
              to="/expedientes"
              className="relative text-gray-700 hover:text-blue-600 transition-colors"
            >
              Expedientes
              {noVistos.total > 0 && (
                <span className="absolute -top-2 -right-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                  {noVistos.total > 99 ? "99+" : noVistos.total}
                </span>
              )}
            </Link>
            <Link
              to="/revisiones"
              className="text-gray-700 hover:text-blue-600 transition-colors"
            >
              Revisiones
            </Link>
          </div>
        </div>
      </div>
    </nav>
  );
}

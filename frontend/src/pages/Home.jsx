import { Link } from "react-router-dom";

export default function Home() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12">
      <h1 className="text-3xl font-bold text-gray-900">Bienvenido a GDE Tracker</h1>
      <p className="mt-2 max-w-2xl text-gray-600">
        Seguimiento de tus Expedientes Electrónicos en la Mesa de Entradas de
        Lanín: cuántos tenés en tu buzón individual y en el grupal, cuáles se
        tramitaron y cuáles se resolvieron.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link
          to="/expedientes"
          className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm transition hover:border-blue-300 hover:shadow-md"
        >
          <h2 className="text-lg font-semibold text-gray-900">Expedientes</h2>
          <p className="mt-1 text-sm text-gray-500">
            Ver el listado de expedientes y su estado.
          </p>
        </Link>
        <Link
          to="/revisiones"
          className="rounded-lg border border-gray-200 bg-white p-6 shadow-sm transition hover:border-blue-300 hover:shadow-md"
        >
          <h2 className="text-lg font-semibold text-gray-900">Revisiones</h2>
          <p className="mt-1 text-sm text-gray-500">
            Ver el historial de revisiones cargadas por expediente.
          </p>
        </Link>
      </div>

      <p className="mt-8 rounded-md border border-dashed border-gray-300 px-4 py-3 text-sm text-gray-500">
        Próximamente: sincronización automática con los buzones individual y
        grupal de GDE, y aviso acá mismo cuando entre un expediente nuevo.
      </p>
    </div>
  );
}

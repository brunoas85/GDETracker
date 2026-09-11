import ExpedientesList from "../components/ExpedientesList";

export default function ExpedientesPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h2 className="mb-6 text-2xl font-bold text-gray-900">Expedientes</h2>
      <ExpedientesList />
    </div>
  );
}

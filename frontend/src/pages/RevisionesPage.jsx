import RevisionesList from "../components/RevisionesList";

export default function RevisionesPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h2 className="text-2xl font-bold text-gray-900">Revisiones</h2>
      <p className="mb-6 text-sm text-gray-500">
        Registro automático: cada vez que la sincronización con GDE ve un
        expediente nuevo, un cambio de estado, o que algo se cayó de los
        buzones, queda anotado acá. No son tus notas manuales — esas están en
        "Observaciones", dentro de cada expediente en la sección Expedientes.
      </p>
      <RevisionesList />
    </div>
  );
}

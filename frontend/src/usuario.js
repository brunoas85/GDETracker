const CLAVE = "gde-tracker:usuario";

export function obtenerUsuarioGuardado() {
  try {
    return localStorage.getItem(CLAVE) || "";
  } catch {
    return "";
  }
}

export function guardarUsuario(nombre) {
  try {
    localStorage.setItem(CLAVE, nombre || "");
  } catch {
    // localStorage no disponible (modo privado, etc.) — no es crítico acá
  }
}

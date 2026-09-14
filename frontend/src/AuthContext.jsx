import { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "./supabaseClient";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  // Se prende con el evento PASSWORD_RECOVERY, que Supabase dispara tanto
  // para "olvidé mi contraseña" como para el link de invitación (ambos
  // dejan una sesión temporal y esperan que la persona fije una contraseña
  // antes de poder usar la app normalmente).
  const [necesitaPassword, setNecesitaPassword] = useState(false);
  // Nombre para mostrar (observaciones, menú de cuenta). Se resuelve desde
  // perfiles.nombre; si todavía no cargó (o es null), el fallback es el
  // email de la sesión.
  const [nombreUsuario, setNombreUsuario] = useState(null);

  useEffect(() => {
    let cancelado = false;

    supabase.auth.getSession().then(({ data }) => {
      if (cancelado) return;
      setSession(data.session ?? null);
      setLoading(false);
    });

    const { data: suscripcion } = supabase.auth.onAuthStateChange((evento, nuevaSesion) => {
      if (cancelado) return;
      setSession(nuevaSesion);
      setLoading(false);
      if (evento === "PASSWORD_RECOVERY") setNecesitaPassword(true);
    });

    return () => {
      cancelado = true;
      suscripcion.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const user = session?.user;
    if (!user) {
      setNombreUsuario(null);
      return;
    }

    let cancelado = false;
    supabase
      .from("perfiles")
      .select("nombre")
      .eq("id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelado) setNombreUsuario(data?.nombre || user.email || "");
      })
      .catch(() => {
        if (!cancelado) setNombreUsuario(user.email || "");
      });

    return () => {
      cancelado = true;
    };
    // Solo nos interesa re-resolver el nombre cuando cambia el usuario logueado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user?.id]);

  const signOut = () => supabase.auth.signOut();

  // Fija la contraseña de la sesión temporal (invitación o recuperación) y
  // deja a la persona lista para usar la app con esa contraseña de ahí en más.
  async function establecerPassword(password) {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw new Error(error.message);
    setNecesitaPassword(false);
  }

  const value = {
    session,
    user: session?.user ?? null,
    loading,
    necesitaPassword,
    establecerPassword,
    nombreUsuario,
    signOut,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth debe usarse dentro de <AuthProvider>");
  }
  return ctx;
}

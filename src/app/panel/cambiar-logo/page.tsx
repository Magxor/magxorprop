"use client";

import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { actualizarLogo } from "../actions";

export default function CambiarLogoPage() {
  const [logoActual, setLogoActual] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);

  async function cargar() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data: fila } = await supabase
      .from("usuarios")
      .select("inmobiliaria_id")
      .eq("auth_user_id", user.id)
      .maybeSingle();
    if (!fila?.inmobiliaria_id) return;
    const { data: inmo } = await supabase
      .from("inmobiliarias")
      .select("logo_url")
      .eq("id", fila.inmobiliaria_id)
      .single();
    setLogoActual(inmo?.logo_url ?? null);
  }

  useEffect(() => {
    cargar();
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);

    setError(null);
    setMensaje(null);
    setCargando(true);

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      setCargando(false);
      setError("Tu sesión expiró. Volvé a iniciar sesión.");
      return;
    }

    const resultado = await actualizarLogo(session.access_token, formData);

    setCargando(false);
    if (!resultado.ok) {
      setError(resultado.error);
      return;
    }
    setMensaje(resultado.mensaje);
    form.reset();
    cargar();
  }

  return (
    <main style={{ padding: 40, fontFamily: "sans-serif", maxWidth: 480 }}>
      <h1>Logo de tu inmobiliaria</h1>
      {logoActual ? (
        <img src={logoActual} alt="Logo actual" style={{ maxWidth: 200, marginBottom: 16 }} />
      ) : (
        <p>Todavía no tenés logo cargado.</p>
      )}
      <form onSubmit={handleSubmit}>
        <label>
          Nuevo logo (PNG, JPG o WEBP, máximo 2 MB)
          <input
            name="logo"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            required
            style={{ display: "block", width: "100%", marginBottom: 12 }}
          />
        </label>
        <button type="submit" disabled={cargando}>
          {cargando ? "Guardando..." : "Guardar"}
        </button>
      </form>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {mensaje && <p>{mensaje}</p>}
    </main>
  );
}
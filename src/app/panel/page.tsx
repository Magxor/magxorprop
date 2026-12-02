"use client";

import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { crearInmobiliaria } from "./actions";

const campo = { display: "block", width: "100%", marginBottom: 12 } as const;

export default function PanelPage() {
  const [acceso, setAcceso] = useState<"cargando" | "ok" | "no">("cargando");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setAcceso(session ? "ok" : "no");
    });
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

    const resultado = await crearInmobiliaria(session.access_token, formData);

    setCargando(false);
    if (!resultado.ok) {
      setError(resultado.error);
      return;
    }
    setMensaje(resultado.mensaje);
    form.reset();
  }

  if (acceso === "cargando") {
    return <main style={{ padding: 40, fontFamily: "sans-serif" }}>Verificando acceso...</main>;
  }

  if (acceso === "no") {
    return (
      <main style={{ padding: 40, fontFamily: "sans-serif" }}>
        <h1>Acceso restringido</h1>
        <p>Necesitás iniciar sesión para ver tu panel.</p>
        <a href="/login">Ir al login</a>
      </main>
    );
  }

  return (
    <main style={{ padding: 40, fontFamily: "sans-serif", maxWidth: 480 }}>
      <h1>Datos de tu inmobiliaria</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Nombre de la inmobiliaria
          <input name="nombre" required style={campo} />
        </label>
        <label>
          Subdominio (así se llamará tu web)
          <input name="subdominio" required placeholder="remax" style={campo} />
        </label>
        <label>
          Email de contacto
          <input name="email" type="email" required style={campo} />
        </label>
        <label>
          WhatsApp
          <input name="whatsapp" required placeholder="+54 9 ..." style={campo} />
        </label>
        <label>
          Dirección (calle y número)
          <input name="direccion" required style={campo} />
        </label>
        <label>
          Localidad
          <input name="localidad" required style={campo} />
        </label>
        <label>
          Provincia
          <input name="provincia" required style={campo} />
        </label>
        <label>
          Horarios de atención
          <textarea name="horarios" required rows={3} style={campo} />
        </label>
        <label>
          Logo (PNG, JPG o WEBP, máximo 2 MB)
          <input name="logo" type="file" accept="image/png,image/jpeg,image/webp" style={campo} />
        </label>
        <button type="submit" disabled={cargando}>
          {cargando ? "Guardando..." : "Guardar inmobiliaria"}
        </button>
      </form>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {mensaje && <p>{mensaje}</p>}
    </main>
  );
}
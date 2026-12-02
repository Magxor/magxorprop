"use client";

import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { crearInmobiliaria, subdominioDisponible } from "./actions";

const campo = { display: "block", width: "100%", marginBottom: 12 } as const;

type Inmo = { nombre: string; subdominio: string; email: string; logo_url: string | null };
type Sede = { direccion: string | null; whatsapp: string | null; horarios: string | null };

export default function PanelPage() {
  const [acceso, setAcceso] = useState<"cargando" | "ok" | "no">("cargando");
  const [inmo, setInmo] = useState<Inmo | null>(null);
  const [sede, setSede] = useState<Sede | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
    const [subdominio, setSubdominio] = useState("");
  const [estadoSub, setEstadoSub] = useState<{ disponible: boolean; motivo?: string } | null>(null);

  async function verificarSubdominio(valor: string) {
    setSubdominio(valor);
    setEstadoSub(null);
    if (!valor.trim()) return;
    const resultado = await subdominioDisponible(valor);
    setEstadoSub(resultado);
  }

  async function cargar() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data: fila } = await supabase
      .from("usuarios")
      .select("inmobiliaria_id")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    if (!fila?.inmobiliaria_id) {
      setInmo(null);
      return;
    }

    const { data: i } = await supabase
      .from("inmobiliarias")
      .select("nombre, subdominio, email, logo_url")
      .eq("id", fila.inmobiliaria_id)
      .single();
    setInmo(i ?? null);

    const { data: s } = await supabase
      .from("sedes")
      .select("direccion, whatsapp, horarios")
      .eq("inmobiliaria_id", fila.inmobiliaria_id)
      .eq("es_principal", true)
      .maybeSingle();
    setSede(s ?? null);
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setAcceso(session ? "ok" : "no");
      if (session) cargar();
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
    cargar();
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

  if (inmo) {
    return (
      <main style={{ padding: 40, fontFamily: "sans-serif", maxWidth: 480 }}>
        <h1>{inmo.nombre}</h1>
        {inmo.logo_url && (
          <img src={inmo.logo_url} alt="Logo" style={{ maxWidth: 160, marginBottom: 16 }} />
        )}
        <p><strong>Subdominio:</strong> {inmo.subdominio}.inmuebles.magxordigital.com.ar</p>
        <p><strong>Email:</strong> {inmo.email}</p>
        <p><strong>Dirección:</strong> {sede?.direccion ?? "—"}</p>
        <p><strong>WhatsApp:</strong> {sede?.whatsapp ?? "—"}</p>
        <p><strong>Horarios:</strong> {sede?.horarios ?? "—"}</p>
        <p><a href="/panel/cambiar-logo">Cambiar logo</a></p>
	<p><a href="/panel/editar">Editar datos</a></p>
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
          Subdominio (así se llamará tu web). No se puede cambiar después.
          <input
            name="subdominio"
            required
            placeholder="remax"
            value={subdominio}
            onChange={(e) => verificarSubdominio(e.target.value)}
            style={campo}
          />
          {estadoSub && (
            <small style={{ color: estadoSub.disponible ? "green" : "crimson" }}>
              {estadoSub.disponible
                ? `Disponible: ${subdominio.trim().toLowerCase()}.inmuebles.magxordigital.com.ar`
                : estadoSub.motivo}
            </small>
          )}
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
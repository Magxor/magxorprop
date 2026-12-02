"use client";

import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { actualizarDatos } from "../actions";

const campo = { display: "block", width: "100%", marginBottom: 12 } as const;

type Valores = {
  nombre: string;
  subdominio: string;
  email: string;
  whatsapp: string;
  direccion: string;
  localidad: string;
  provincia: string;
  horarios: string;
};

type SedeFila = {
  direccion: string | null;
  whatsapp: string | null;
  horarios: string | null;
  localidades: { nombre: string; provincias: { nombre: string }[] }[];
};

const vacio: Valores = {
  nombre: "", subdominio: "", email: "", whatsapp: "",
  direccion: "", localidad: "", provincia: "", horarios: "",
};

export default function EditarPanelPage() {
  const [valores, setValores] = useState<Valores>(vacio);
  const [cargado, setCargado] = useState(false);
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

    const { data: i } = await supabase
      .from("inmobiliarias")
      .select("nombre, subdominio, email")
      .eq("id", fila.inmobiliaria_id)
      .single();

    const { data: s } = await supabase
      .from("sedes")
      .select("direccion, whatsapp, horarios, localidades(nombre, provincias(nombre))")
      .eq("inmobiliaria_id", fila.inmobiliaria_id)
      .eq("es_principal", true)
      .maybeSingle();

    const sede = s as unknown as SedeFila | null;
    const loc = sede?.localidades?.[0];

    setValores({
      nombre: i?.nombre ?? "",
      subdominio: i?.subdominio ?? "",
      email: i?.email ?? "",
      whatsapp: sede?.whatsapp ?? "",
      direccion: sede?.direccion ?? "",
      localidad: loc?.nombre ?? "",
      provincia: loc?.provincias?.[0]?.nombre ?? "",
      horarios: sede?.horarios ?? "",
    });
  }

  useEffect(() => {
    cargar().then(() => setCargado(true));
  }, []);

  function cambiar(campoNombre: keyof Valores, valor: string) {
    setValores((prev) => ({ ...prev, [campoNombre]: valor }));
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);

    setError(null);
    setMensaje(null);
    setCargando(true);

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      setCargando(false);
      setError("Tu sesión expiró. Volvé a iniciar sesión.");
      return;
    }

    const resultado = await actualizarDatos(session.access_token, formData);

    setCargando(false);
    if (!resultado.ok) {
      setError(resultado.error);
      return;
    }
    setMensaje(resultado.mensaje);
  }

  if (!cargado) {
    return <main style={{ padding: 40, fontFamily: "sans-serif" }}>Cargando datos...</main>;
  }

  return (
    <main style={{ padding: 40, fontFamily: "sans-serif", maxWidth: 480 }}>
      <h1>Editar datos</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Nombre de la inmobiliaria
          <input name="nombre" required value={valores.nombre}
            onChange={(e) => cambiar("nombre", e.target.value)} style={campo} />
        </label>
        <label>
          Subdominio (no se puede cambiar)
          <input value={valores.subdominio} disabled style={{ ...campo, background: "#eee" }} />
        </label>
        <label>
          Email de contacto
          <input name="email" type="email" required value={valores.email}
            onChange={(e) => cambiar("email", e.target.value)} style={campo} />
        </label>
        <label>
          WhatsApp
          <input name="whatsapp" required value={valores.whatsapp}
            onChange={(e) => cambiar("whatsapp", e.target.value)} style={campo} />
        </label>
        <label>
          Dirección (calle y número)
          <input name="direccion" required value={valores.direccion}
            onChange={(e) => cambiar("direccion", e.target.value)} style={campo} />
        </label>
        <label>
          Localidad
          <input name="localidad" required value={valores.localidad}
            onChange={(e) => cambiar("localidad", e.target.value)} style={campo} />
        </label>
        <label>
          País
          <input value="Argentina" disabled style={{ ...campo, background: "#eee" }} />
        </label>
        <label>
          Provincia
          <input name="provincia" required value={valores.provincia}
            onChange={(e) => cambiar("provincia", e.target.value)} style={campo} />
        </label>
        <label>
          Horarios de atención
          <textarea name="horarios" required rows={3} value={valores.horarios}
            onChange={(e) => cambiar("horarios", e.target.value)} style={campo} />
        </label>
        <button type="submit" disabled={cargando}>
          {cargando ? "Guardando..." : "Guardar cambios"}
        </button>
      </form>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {mensaje && <p>{mensaje}</p>}
      <p><a href="/panel">Volver al panel</a></p>
    </main>
  );
}
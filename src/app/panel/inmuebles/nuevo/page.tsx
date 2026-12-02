"use client";

import { useEffect, useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { crearInmueble } from "../actions";

const campo = { display: "block", width: "100%", marginBottom: 12 } as const;

type Tipo = { id: number; nombre: string };
type Caract = { id: number; nombre: string; grupo: string; ambito: string; operaciones: string[] };
type Etiqueta = { operacion: string; etiqueta: string };
type Pais = { id: number; nombre: string };
type Provincia = { nombre: string };

// Deja solo dígitos y agrega puntos de miles: 1500000 -> "1.500.000"
function formatearMiles(digitos: string): string {
  return digitos.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export default function NuevoInmueblePage() {
  const [tipos, setTipos] = useState<Tipo[]>([]);
  const [caracts, setCaracts] = useState<Caract[]>([]);
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([]);
  const [paises, setPaises] = useState<Pais[]>([]);
  const [paisId, setPaisId] = useState<number | "">("");
  const [provincias, setProvincias] = useState<Provincia[]>([]);
  const [provinciaElegida, setProvinciaElegida] = useState("");
  const [operacion, setOperacion] = useState("");
  const [seleccionadas, setSeleccionadas] = useState<number[]>([]);
  const [precio, setPrecio] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);

  async function cargarProvincias(id: number) {
    const { data } = await supabase
      .from("provincias")
      .select("nombre")
      .eq("pais_id", id)
      .order("nombre");
    setProvincias(data ?? []);
  }

  useEffect(() => {
    supabase
      .from("tipos_inmueble")
      .select("id, nombre")
      .order("orden")
      .then(({ data }) => setTipos((data as Tipo[]) ?? []));
    supabase
      .from("caracteristicas")
      .select("id, nombre, grupo, ambito, operaciones")
      .order("orden")
      .then(({ data }) => setCaracts((data as Caract[]) ?? []));
    supabase
      .from("operacion_etiquetas")
      .select("operacion, etiqueta")
      .eq("audiencia", "inmobiliaria")
      .then(({ data }) => setEtiquetas((data as Etiqueta[]) ?? []));

    // Países habilitados para la cuenta. El primero queda seleccionado por defecto.
    supabase
      .from("cuenta_paises")
      .select("pais_id")
      .then(async ({ data: cp }) => {
        const ids = (cp ?? []).map((x) => x.pais_id);
        if (ids.length === 0) return;
        const { data: ps } = await supabase
          .from("paises")
          .select("id, nombre")
          .in("id", ids)
          .order("nombre");
        const lista = (ps as Pais[]) ?? [];
        setPaises(lista);
        if (lista.length > 0) {
          setPaisId(lista[0].id);
          cargarProvincias(lista[0].id);
        }
      });
  }, []);

  // En el MVP solo venta y alquiler largo
  const opciones = etiquetas.filter((e) => e.operacion !== "alquiler_temporario");

  // Solo muestra las características que corresponden a la operación elegida
  const visibles = caracts.filter((c) => operacion !== "" && c.operaciones.includes(operacion));
  const grupos = Array.from(new Set(visibles.map((c) => c.grupo)));

  function cambiarOperacion(valor: string) {
    setOperacion(valor);
    // Quita las casillas marcadas que no aplican a la nueva operación
    setSeleccionadas((prev) =>
      prev.filter((id) => caracts.find((c) => c.id === id)?.operaciones.includes(valor))
    );
  }

  function alternar(id: number) {
    setSeleccionadas((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);
    formData.set("operacion", operacion);
    formData.set("precio", precio); // solo dígitos, sin puntos
    formData.delete("caracteristicas");
    seleccionadas.forEach((id) => formData.append("caracteristicas", String(id)));

    setError(null);
    setMensaje(null);
    setCargando(true);

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      setCargando(false);
      setError("Tu sesión expiró. Volvé a iniciar sesión.");
      return;
    }

    const resultado = await crearInmueble(session.access_token, formData);

    setCargando(false);
    if (!resultado.ok) {
      setError(resultado.error);
      return;
    }
    setMensaje(resultado.mensaje);
    form.reset();
    setOperacion("");
    setSeleccionadas([]);
    setProvinciaElegida("");
    setPrecio("");
  }

  return (
    <main style={{ padding: 40, fontFamily: "sans-serif", maxWidth: 520 }}>
      <h1>Cargar inmueble</h1>
      <form onSubmit={handleSubmit}>
        <label>
          Tipo de operación
          <select value={operacion} onChange={(e) => cambiarOperacion(e.target.value)} required style={campo}>
            <option value="" disabled>Elegí una operación</option>
            {opciones.map((o) => (
              <option key={o.operacion} value={o.operacion}>{o.etiqueta}</option>
            ))}
          </select>
        </label>

        <label>
          Tipo de inmueble
          <select name="tipo_id" required defaultValue="" style={campo}>
            <option value="" disabled>Elegí un tipo</option>
            {tipos.map((t) => (
              <option key={t.id} value={t.id}>{t.nombre}</option>
            ))}
          </select>
        </label>

        <label>
          Título
          <input name="titulo" required style={campo} />
        </label>

        <label>
          Descripción
          <textarea name="descripcion" rows={3} style={campo} />
        </label>

        <label>
          País
          <select value={paisId} disabled style={{ ...campo, background: "#eee" }}>
            {paises.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre}</option>
            ))}
          </select>
        </label>

        <label>
          Provincia
          <select
            name="provincia"
            required
            value={provinciaElegida}
            onChange={(e) => setProvinciaElegida(e.target.value)}
            style={campo}
          >
            <option value="" disabled>Elegí una provincia</option>
            {provincias.map((p) => (
              <option key={p.nombre} value={p.nombre}>{p.nombre}</option>
            ))}
          </select>
        </label>

        <label>
          Localidad
          <input name="localidad" required style={campo} />
        </label>

        <label>
          Dirección (calle y número)
          <input name="direccion" required style={campo} />
        </label>

        <label>
          Moneda
          <select name="moneda" defaultValue="ARS" style={campo}>
            <option value="ARS">Pesos (ARS)</option>
            <option value="USD">Dólares (USD)</option>
          </select>
        </label>

        <label>
          Precio
          <input
            type="text"
            inputMode="numeric"
            placeholder="0"
            required
            value={formatearMiles(precio)}
            onChange={(e) => setPrecio(e.target.value.replace(/\D/g, "").slice(0, 15))}
            style={campo}
          />
        </label>

        <label>
          Superficie total (m²)
          <input name="superficie_total" type="number" step="any" min="0" style={campo} />
        </label>
        <label>
          Superficie cubierta (m²)
          <input name="superficie_cubierta" type="number" step="any" min="0" style={campo} />
        </label>
        <label>
          Ambientes
          <input name="ambientes" type="number" min="0" style={campo} />
        </label>
        <label>
          Dormitorios
          <input name="dormitorios" type="number" min="0" style={campo} />
        </label>
        <label>
          Baños
          <input name="banos" type="number" min="0" style={campo} />
        </label>
        <label>
          Antigüedad (años)
          <input name="antiguedad" type="number" min="0" style={campo} />
        </label>
        <label>
          Estado de conservación
          <input name="estado_conservacion" placeholder="Bueno, a refaccionar..." style={campo} />
        </label>

        {operacion === "alquiler_largo" && (
          <fieldset style={{ marginBottom: 16 }}>
            <legend>Condiciones del alquiler</legend>
            <label>
              Garantía
              <input name="garantia" placeholder="Propietaria, seguro de caución..." style={campo} />
            </label>
            <label style={{ display: "block", marginBottom: 12 }}>
              <input name="expensas_incluidas" type="checkbox" /> Expensas incluidas
            </label>
            <label>
              Monto de expensas
              <input name="expensas_monto" type="number" step="any" min="0" style={campo} />
            </label>
            <label>
              Plazo mínimo (meses)
              <input name="plazo_minimo_meses" type="number" min="1" style={campo} />
            </label>
          </fieldset>
        )}

        {operacion !== "" && (
          <fieldset style={{ marginBottom: 16 }}>
            <legend>Características</legend>
            {grupos.map((g) => (
              <div key={g} style={{ marginBottom: 8 }}>
                <strong>{g}</strong>
                {visibles.filter((c) => c.grupo === g).map((c) => (
                  <label key={c.id} style={{ display: "block" }}>
                    <input
                      type="checkbox"
                      checked={seleccionadas.includes(c.id)}
                      onChange={() => alternar(c.id)}
                    />{" "}
                    {c.nombre}
                  </label>
                ))}
              </div>
            ))}
          </fieldset>
        )}

        <button type="submit" disabled={cargando}>
          {cargando ? "Guardando..." : "Publicar inmueble"}
        </button>
      </form>

      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {mensaje && <p>{mensaje}</p>}
    </main>
  );
}
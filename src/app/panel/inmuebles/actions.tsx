"use server";

import { supabaseAdmin } from "@/lib/supabase-admin";

type Resultado = { ok: true; mensaje: string } | { ok: false; error: string };

const OPERACIONES = ["venta", "alquiler_largo"];
const MONEDAS = ["ARS", "USD"];

function texto(fd: FormData, clave: string): string {
  return String(fd.get(clave) ?? "").trim();
}

// Devuelve null si está vacío, NaN si no es un número válido
function numero(fd: FormData, clave: string): number | null {
  const valor = String(fd.get(clave) ?? "").trim();
  if (!valor) return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : NaN;
}

export async function crearInmueble(
  accessToken: string,
  formData: FormData
): Promise<Resultado> {
  // 1. Sesión y rol
  const { data: { user }, error: errorSesion } = await supabaseAdmin.auth.getUser(accessToken);
  if (errorSesion || !user) return { ok: false, error: "Sesión inválida." };

  const { data: quien } = await supabaseAdmin
    .from("usuarios")
    .select("rol, cuenta_id, inmobiliaria_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!quien || quien.rol !== "titular" || !quien.inmobiliaria_id || !quien.cuenta_id) {
    return { ok: false, error: "No autorizado." };
  }

  // 2. Datos obligatorios
  const tipoId = numero(formData, "tipo_id");
  const operacion = texto(formData, "operacion");
  const precio = numero(formData, "precio");
  const moneda = texto(formData, "moneda") || "ARS";
  const titulo = texto(formData, "titulo");
  const direccion = texto(formData, "direccion");
  const localidadNombre = texto(formData, "localidad");
  const provinciaNombre = texto(formData, "provincia");

  if (!tipoId || !Number.isInteger(tipoId) || tipoId <= 0) {
    return { ok: false, error: "Elegí un tipo de inmueble." };
  }
  if (!OPERACIONES.includes(operacion)) {
    return { ok: false, error: "Elegí una operación válida." };
  }
  if (precio === null || Number.isNaN(precio) || precio < 0) {
    return { ok: false, error: "El precio debe ser un número válido." };
  }
  if (!MONEDAS.includes(moneda)) {
    return { ok: false, error: "La moneda debe ser ARS o USD." };
  }
  if (!titulo || !direccion || !localidadNombre || !provinciaNombre) {
    return { ok: false, error: "Completá título, dirección, localidad y provincia." };
  }

  // 3. Datos opcionales numéricos
  const superficieTotal = numero(formData, "superficie_total");
  const superficieCubierta = numero(formData, "superficie_cubierta");
  const ambientes = numero(formData, "ambientes");
  const dormitorios = numero(formData, "dormitorios");
  const banos = numero(formData, "banos");
  const antiguedad = numero(formData, "antiguedad");
  const numericos = [superficieTotal, superficieCubierta, ambientes, dormitorios, banos, antiguedad];
  if (numericos.some((n) => Number.isNaN(n))) {
    return { ok: false, error: "Revisá los números: superficie, ambientes, dormitorios, baños y antigüedad." };
  }

  // 4. Datos de alquiler largo (solo si corresponden)
  const esAlquiler = operacion === "alquiler_largo";
  const expensasMonto = esAlquiler ? numero(formData, "expensas_monto") : null;
  const plazoMeses = esAlquiler ? numero(formData, "plazo_minimo_meses") : null;
  if (Number.isNaN(expensasMonto) || Number.isNaN(plazoMeses)) {
    return { ok: false, error: "Revisá los montos de expensas y el plazo." };
  }

  // 5. Sede principal de la inmobiliaria
  const { data: sede } = await supabaseAdmin
    .from("sedes")
    .select("id")
    .eq("inmobiliaria_id", quien.inmobiliaria_id)
    .eq("es_principal", true)
    .single();
  if (!sede) return { ok: false, error: "Primero completá los datos de la inmobiliaria." };

  // 6. País habilitado para la cuenta (el inmueble debe estar en ese país)
  const { data: paisCuenta } = await supabaseAdmin
    .from("cuenta_paises")
    .select("pais_id")
    .eq("cuenta_id", quien.cuenta_id)
    .limit(1)
    .single();
  if (!paisCuenta) return { ok: false, error: "Tu cuenta no tiene un país habilitado." };

  // 7. Provincia y localidad (se reutilizan o se crean sin duplicar)
  const { data: provinciaId, error: errorProv } = await supabaseAdmin.rpc(
    "obtener_o_crear_provincia",
    { p_pais: paisCuenta.pais_id, p_nombre: provinciaNombre }
  );
  if (errorProv || !provinciaId) {
    return { ok: false, error: `Error con la provincia: ${errorProv?.message}` };
  }

  const { data: localidadId, error: errorLoc } = await supabaseAdmin.rpc(
    "obtener_o_crear_localidad",
    { p_provincia: provinciaId, p_nombre: localidadNombre }
  );
  if (errorLoc || !localidadId) {
    return { ok: false, error: `Error con la localidad: ${errorLoc?.message}` };
  }

  // 8. Características elegidas, validadas contra la operación
  const idsElegidos = formData.getAll("caracteristicas").map((v) => Number(v)).filter((n) => n > 0);
  let caracteristicasValidas: { id: number; ambito: string }[] = [];
  if (idsElegidos.length > 0) {
    const { data: catalogo, error: errorCat } = await supabaseAdmin
      .from("caracteristicas")
      .select("id, ambito, operaciones")
      .in("id", idsElegidos);
    if (errorCat) return { ok: false, error: `Error al leer características: ${errorCat.message}` };

    caracteristicasValidas = (catalogo ?? [])
      .filter((c) => (c.operaciones as string[]).includes(operacion))
      .map((c) => ({ id: c.id, ambito: c.ambito }));
  }

  // 9. Inmueble
  const { data: inmueble, error: errorInmueble } = await supabaseAdmin
    .from("inmuebles")
    .insert({
      inmobiliaria_id: quien.inmobiliaria_id,
      sede_id: sede.id,
      tipo_id: tipoId,
      localidad_id: localidadId,
      direccion,
      titulo,
      descripcion: texto(formData, "descripcion") || null,
      superficie_total: superficieTotal,
      superficie_cubierta: superficieCubierta,
      ambientes,
      dormitorios,
      banos,
      antiguedad,
      estado_conservacion: texto(formData, "estado_conservacion") || null,
    })
    .select("id")
    .single();
  if (errorInmueble || !inmueble) {
    return { ok: false, error: `Error al crear el inmueble: ${errorInmueble?.message}` };
  }

  // Si algo falla después, se borra el inmueble y, por cascada, lo que se haya guardado
  async function deshacer(motivo: string): Promise<Resultado> {
    await supabaseAdmin.from("inmuebles").delete().eq("id", inmueble!.id);
    return { ok: false, error: motivo };
  }

  // 10. Publicación
  const { data: publicacion, error: errorPub } = await supabaseAdmin
    .from("publicaciones")
    .insert({
      inmueble_id: inmueble.id,
      inmobiliaria_id: quien.inmobiliaria_id,
      operacion,
      precio,
      moneda,
    })
    .select("id")
    .single();
  if (errorPub || !publicacion) {
    return deshacer(
      errorPub?.code === "23505"
        ? "Este inmueble ya tiene una publicación activa para esta operación."
        : `Error al publicar: ${errorPub?.message}`
    );
  }

  // 11. Datos de alquiler largo
  if (esAlquiler) {
    const { error: errorAlq } = await supabaseAdmin.from("publicacion_alquiler").insert({
      publicacion_id: publicacion.id,
      garantia: texto(formData, "garantia") || null,
      expensas_incluidas: formData.get("expensas_incluidas") === "on",
      expensas_monto: expensasMonto,
      plazo_minimo_meses: plazoMeses,
    });
    if (errorAlq) return deshacer(`Error al guardar los datos de alquiler: ${errorAlq.message}`);
  }

  // 12. Características: unas van al inmueble y otras a la publicación
  const delInmueble = caracteristicasValidas.filter((c) => c.ambito === "inmueble");
  const deLaPublicacion = caracteristicasValidas.filter((c) => c.ambito === "publicacion");

  if (delInmueble.length > 0) {
    const { error: errorCI } = await supabaseAdmin.from("inmueble_caracteristicas").insert(
      delInmueble.map((c) => ({ inmueble_id: inmueble.id, caracteristica_id: c.id }))
    );
    if (errorCI) return deshacer(`Error al guardar características: ${errorCI.message}`);
  }

  if (deLaPublicacion.length > 0) {
    const { error: errorCP } = await supabaseAdmin.from("publicacion_caracteristicas").insert(
      deLaPublicacion.map((c) => ({ publicacion_id: publicacion.id, caracteristica_id: c.id }))
    );
    if (errorCP) return deshacer(`Error al guardar condiciones: ${errorCP.message}`);
  }

  return { ok: true, mensaje: `Inmueble publicado: ${titulo}` };
}
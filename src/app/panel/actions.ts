"use server";

import { supabaseAdmin } from "@/lib/supabase-admin";

type Resultado = { ok: true; mensaje: string } | { ok: false; error: string };

const SUBDOMINIO_REGEX = /^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])?$/;
const TIPOS_LOGO = ["image/png", "image/jpeg", "image/webp"];
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export async function crearInmobiliaria(
  accessToken: string,
  formData: FormData
): Promise<Resultado> {
  // 1. Sesión y rol
  const { data: { user }, error: errorSesion } = await supabaseAdmin.auth.getUser(accessToken);
  if (errorSesion || !user) return { ok: false, error: "Sesión inválida." };

  const { data: quien } = await supabaseAdmin
    .from("usuarios")
    .select("id, rol, cuenta_id, inmobiliaria_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!quien || quien.rol !== "titular" || !quien.cuenta_id) {
    return { ok: false, error: "No autorizado." };
  }
  if (quien.inmobiliaria_id) {
    return { ok: false, error: "Tu cuenta ya tiene una inmobiliaria." };
  }

  // 2. Datos del formulario
  const nombre = String(formData.get("nombre") ?? "").trim();
  const subdominio = String(formData.get("subdominio") ?? "").trim().toLowerCase();
  const email = String(formData.get("email") ?? "").trim();
  const whatsapp = String(formData.get("whatsapp") ?? "").trim();
  const direccion = String(formData.get("direccion") ?? "").trim();
  const localidadNombre = String(formData.get("localidad") ?? "").trim();
  const provinciaNombre = String(formData.get("provincia") ?? "").trim();
  const horarios = String(formData.get("horarios") ?? "").trim();
  const logo = formData.get("logo");

  if (!nombre || !email || !whatsapp || !direccion || !localidadNombre || !provinciaNombre || !horarios) {
    return { ok: false, error: "Completá todos los campos obligatorios." };
  }
  if (!SUBDOMINIO_REGEX.test(subdominio)) {
    return { ok: false, error: "El subdominio solo puede tener letras minúsculas, números y guiones." };
  }
  if (logo instanceof File && logo.size > 0) {
    if (!TIPOS_LOGO.includes(logo.type)) {
      return { ok: false, error: "El logo debe ser PNG, JPG o WEBP." };
    }
    if (logo.size > MAX_LOGO_BYTES) {
      return { ok: false, error: "El logo no puede pesar más de 2 MB." };
    }
  }

  // 3. País Argentina
  const { data: pais, error: errorPais } = await supabaseAdmin
    .from("paises")
    .select("id")
    .eq("iso", "AR")
    .single();
  if (errorPais || !pais) return { ok: false, error: "No se encontró Argentina." };

  // 4. Provincia y localidad: se reutilizan si existen, o se crean sin duplicar
  const { data: provinciaId, error: errorProv } = await supabaseAdmin.rpc(
    "obtener_o_crear_provincia",
    { p_pais: pais.id, p_nombre: provinciaNombre }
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

  // 5. Logo (opcional), en el bucket público "logos"
  let logoUrl: string | null = null;
  if (logo instanceof File && logo.size > 0) {
    const extension = logo.type === "image/png" ? "png" : logo.type === "image/webp" ? "webp" : "jpg";
    const ruta = `${subdominio}/logo-${Date.now()}.${extension}`;

    const { error: errorSubida } = await supabaseAdmin.storage
      .from("logos")
      .upload(ruta, logo, { contentType: logo.type, upsert: false });
    if (errorSubida) {
      return { ok: false, error: `No se pudo subir el logo: ${errorSubida.message}` };
    }

    const { data: publica } = supabaseAdmin.storage.from("logos").getPublicUrl(ruta);
    logoUrl = publica.publicUrl;
  }

  // 6. Inmobiliaria
  const { data: inmobiliaria, error: errorInmo } = await supabaseAdmin
    .from("inmobiliarias")
    .insert({
      cuenta_id: quien.cuenta_id,
      nombre,
      subdominio,
      email,
      logo_url: logoUrl,
    })
    .select("id")
    .single();

  if (errorInmo || !inmobiliaria) {
    if (errorInmo?.code === "23505") {
      return { ok: false, error: "Ese subdominio ya está en uso. Elegí otro." };
    }
    if (errorInmo?.code === "23514") {
      return { ok: false, error: "Ese subdominio no está disponible. Elegí otro." };
    }
    return { ok: false, error: `Error al crear la inmobiliaria: ${errorInmo?.message}` };
  }

  // 7. Sede principal con dirección, WhatsApp y horarios
  const { error: errorSede } = await supabaseAdmin.from("sedes").insert({
    inmobiliaria_id: inmobiliaria.id,
    nombre: "Sede principal",
    localidad_id: localidadId,
    direccion,
    whatsapp,
    horarios,
    es_principal: true,
  });
  if (errorSede) {
    // Si falla la sede, se deshace la inmobiliaria para no dejar datos a medias
    await supabaseAdmin.from("inmobiliarias").delete().eq("id", inmobiliaria.id);
    return { ok: false, error: `No se pudo crear la sede: ${errorSede.message}` };
  }

  // 8. Vincular la inmobiliaria al titular
  const { error: errorVinculo } = await supabaseAdmin
    .from("usuarios")
    .update({ inmobiliaria_id: inmobiliaria.id })
    .eq("id", quien.id);
  if (errorVinculo) {
    return {
      ok: false,
      error: `La inmobiliaria se creó, pero no se vinculó a tu usuario: ${errorVinculo.message}`,
    };
  }

  return {
    ok: true,
    mensaje: `Inmobiliaria creada: ${subdominio}.inmuebles.magxordigital.com.ar`,
  };
}

// Quita de la URL pública la ruta del archivo dentro del bucket "logos"
function rutaDesdeUrl(url: string): string | null {
  const marca = "/object/public/logos/";
  const i = url.indexOf(marca);
  return i === -1 ? null : decodeURIComponent(url.slice(i + marca.length));
}

export async function actualizarLogo(
  accessToken: string,
  formData: FormData
): Promise<Resultado> {
  // 1. Sesión y rol
  const { data: { user }, error: errorSesion } = await supabaseAdmin.auth.getUser(accessToken);
  if (errorSesion || !user) return { ok: false, error: "Sesión inválida." };

  const { data: quien } = await supabaseAdmin
    .from("usuarios")
    .select("rol, inmobiliaria_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!quien || quien.rol !== "titular" || !quien.inmobiliaria_id) {
    return { ok: false, error: "No autorizado." };
  }

  // 2. Validar el archivo nuevo
  const logo = formData.get("logo");
  if (!(logo instanceof File) || logo.size === 0) {
    return { ok: false, error: "Elegí una imagen para el logo." };
  }
  if (!TIPOS_LOGO.includes(logo.type)) {
    return { ok: false, error: "El logo debe ser PNG, JPG o WEBP." };
  }
  if (logo.size > MAX_LOGO_BYTES) {
    return { ok: false, error: "El logo no puede pesar más de 2 MB." };
  }

  const { data: inmo, error: errorInmo } = await supabaseAdmin
    .from("inmobiliarias")
    .select("id, subdominio, logo_url")
    .eq("id", quien.inmobiliaria_id)
    .single();
  if (errorInmo || !inmo) return { ok: false, error: "No se encontró la inmobiliaria." };

  // 3. Subir el nuevo. Si falla, el anterior queda intacto.
  const extension = logo.type === "image/png" ? "png" : logo.type === "image/webp" ? "webp" : "jpg";
  const ruta = `${inmo.subdominio}/logo-${Date.now()}.${extension}`;

  const { error: errorSubida } = await supabaseAdmin.storage
    .from("logos")
    .upload(ruta, logo, { contentType: logo.type, upsert: false });
  if (errorSubida) {
    return { ok: false, error: `No se pudo subir el logo: ${errorSubida.message}` };
  }

  const { data: publica } = supabaseAdmin.storage.from("logos").getPublicUrl(ruta);

  // 4. Guardar la nueva URL. Si falla, se borra el archivo nuevo y el anterior queda.
  const { error: errorUpdate } = await supabaseAdmin
    .from("inmobiliarias")
    .update({ logo_url: publica.publicUrl })
    .eq("id", inmo.id);
  if (errorUpdate) {
    await supabaseAdmin.storage.from("logos").remove([ruta]);
    return { ok: false, error: `No se pudo guardar el logo: ${errorUpdate.message}` };
  }

  // 5. Recién ahora se borra el logo anterior, si existía
  if (inmo.logo_url) {
    const rutaAnterior = rutaDesdeUrl(inmo.logo_url);
    if (rutaAnterior) {
      await supabaseAdmin.storage.from("logos").remove([rutaAnterior]);
    }
  }

  return { ok: true, mensaje: "Logo actualizado." };
}

export async function actualizarDatos(
  accessToken: string,
  formData: FormData
): Promise<Resultado> {
  // 1. Sesión y rol
  const { data: { user }, error: errorSesion } = await supabaseAdmin.auth.getUser(accessToken);
  if (errorSesion || !user) return { ok: false, error: "Sesión inválida." };

  const { data: quien } = await supabaseAdmin
    .from("usuarios")
    .select("rol, inmobiliaria_id")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (!quien || quien.rol !== "titular" || !quien.inmobiliaria_id) {
    return { ok: false, error: "No autorizado." };
  }

  // 2. Datos del formulario. El subdominio no se acepta: queda fijo.
  const nombre = String(formData.get("nombre") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const whatsapp = String(formData.get("whatsapp") ?? "").trim();
  const direccion = String(formData.get("direccion") ?? "").trim();
  const localidadNombre = String(formData.get("localidad") ?? "").trim();
  const provinciaNombre = String(formData.get("provincia") ?? "").trim();
  const horarios = String(formData.get("horarios") ?? "").trim();

  if (!nombre || !email || !whatsapp || !direccion || !localidadNombre || !provinciaNombre || !horarios) {
    return { ok: false, error: "Completá todos los campos obligatorios." };
  }

  // 3. Inmobiliaria: nombre y email
  const { error: errorInmo } = await supabaseAdmin
    .from("inmobiliarias")
    .update({ nombre, email })
    .eq("id", quien.inmobiliaria_id);
  if (errorInmo) return { ok: false, error: `Error al guardar: ${errorInmo.message}` };

  // 4. Sede principal: dirección, localidad, WhatsApp y horarios
  const { data: pais } = await supabaseAdmin
    .from("paises")
    .select("id")
    .eq("iso", "AR")
    .single();
  if (!pais) return { ok: false, error: "No se encontró Argentina." };

  const { data: provinciaId, error: errorProv } = await supabaseAdmin.rpc(
    "obtener_o_crear_provincia",
    { p_pais: pais.id, p_nombre: provinciaNombre }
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

  const { error: errorSede } = await supabaseAdmin
    .from("sedes")
    .update({ direccion, whatsapp, horarios, localidad_id: localidadId })
    .eq("inmobiliaria_id", quien.inmobiliaria_id)
    .eq("es_principal", true);
  if (errorSede) return { ok: false, error: `Error al guardar la sede: ${errorSede.message}` };

  return { ok: true, mensaje: "Datos actualizados." };
}

const SUBDOMINIOS_RESERVADOS = ["www", "admin", "api", "app", "panel", "mail", "inmuebles", "ftp", "static", "cdn", "soporte", "ayuda"];

export async function subdominioDisponible(
  subdominioCrudo: string
): Promise<{ disponible: boolean; motivo?: string }> {
  const subdominio = subdominioCrudo.trim().toLowerCase();

  if (!subdominio) return { disponible: false, motivo: "Escribí un subdominio." };
  if (!SUBDOMINIO_REGEX.test(subdominio)) {
    return { disponible: false, motivo: "Solo letras minúsculas, números y guiones." };
  }
  if (SUBDOMINIOS_RESERVADOS.includes(subdominio)) {
    return { disponible: false, motivo: "Ese nombre está reservado por la plataforma." };
  }

  const { count, error } = await supabaseAdmin
    .from("inmobiliarias")
    .select("id", { count: "exact", head: true })
    .eq("subdominio", subdominio);

  if (error) return { disponible: false, motivo: "No se pudo verificar. Probá de nuevo." };
  if ((count ?? 0) > 0) return { disponible: false, motivo: "Ese subdominio ya está en uso." };

  return { disponible: true };
}
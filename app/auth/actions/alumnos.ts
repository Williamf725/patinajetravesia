'use server'

import { v2 as cloudinary } from 'cloudinary'
import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { supabaseAdmin } from '@/lib/supabase/admin'

const ADMIN_EMAIL = 'clubdepatinajetravesia@gmail.com'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_POR_LOTE = 300

cloudinary.config({
  cloud_name: process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
})

async function checkAdmin() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user?.email !== ADMIN_EMAIL) throw new Error('Unauthorized')
}

/** Obtiene public_id y tipo de recurso a partir de una URL de Cloudinary. */
function cloudinaryAsset(url: string | null | undefined) {
  if (!url || !url.includes('res.cloudinary.com')) return null
  const match = url.match(/\/(image|video|raw)\/upload\/(?:v\d+\/)?([^?#]+)$/)
  if (!match) return null
  const resourceType = match[1] as 'image' | 'video' | 'raw'
  const path = decodeURIComponent(match[2])
  // En recursos "raw" la extensión forma parte del public_id.
  const publicId = resourceType === 'raw' ? path : path.replace(/\.[a-z0-9]+$/i, '')
  return { publicId, resourceType }
}

async function borrarCuentasAuth(emails: Set<string>) {
  if (emails.size === 0) return 0
  let borradas = 0
  const ids: string[] = []

  for (let page = 1; page <= 50; page++) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    for (const u of data.users) {
      if (u.email && emails.has(u.email.toLowerCase())) ids.push(u.id)
    }
    if (data.users.length < 1000) break
  }

  for (const id of ids) {
    const { error } = await supabaseAdmin.auth.admin.deleteUser(id)
    if (error) console.error('No se pudo borrar la cuenta de acceso:', error.message)
    else borradas++
  }
  return borradas
}

/**
 * Elimina alumnos y toda su información: asistencia, registros QR y NFC,
 * pagos, inscripciones, notificaciones, pedidos, comprobantes en Cloudinary
 * y su cuenta de acceso (con sus logs de inicio de sesión).
 */
export async function eliminarAlumnos(alumnoIds: string[]) {
  await checkAdmin()

  const ids = Array.from(new Set(alumnoIds)).filter(id => UUID_RE.test(id))
  if (ids.length === 0) throw new Error('No hay alumnos válidos para eliminar.')
  if (ids.length > MAX_POR_LOTE) throw new Error(`Máximo ${MAX_POR_LOTE} alumnos por operación.`)

  const [{ data: alumnos, error: alumnosError }, { data: inscripciones }] = await Promise.all([
    supabaseAdmin.from('alumnos').select('id, email, comprobante_inscripcion_url').in('id', ids),
    supabaseAdmin.from('inscripciones').select('comprobante_url').in('alumno_id', ids),
  ])
  if (alumnosError) throw new Error(alumnosError.message)
  if (!alumnos || alumnos.length === 0) return { eliminados: 0, cuentas: 0 }

  const encontrados = alumnos.map(a => a.id)

  // Tablas sin ON DELETE CASCADE: se limpian primero para que el borrado no falle.
  for (const tabla of ['nfc_logs', 'pedidos'] as const) {
    const { error } = await supabaseAdmin.from(tabla).delete().in('alumno_id', encontrados)
    if (error) throw new Error(`Error limpiando ${tabla}: ${error.message}`)
  }

  // El resto (asistencia, asistencia_qr, pagos, inscripciones, notificaciones) cae en cascada.
  const { error: deleteError } = await supabaseAdmin.from('alumnos').delete().in('id', encontrados)
  if (deleteError) throw new Error(deleteError.message)

  const emails = new Set(
    alumnos
      .map(a => a.email?.toLowerCase().trim())
      .filter((e): e is string => !!e && e !== ADMIN_EMAIL)
  )

  let cuentas = 0
  try {
    cuentas = await borrarCuentasAuth(emails)
  } catch (error) {
    console.error('Error borrando cuentas de acceso:', error)
  }

  // Comprobantes en Cloudinary: mejor esfuerzo, no bloquea la eliminación.
  const assets = [
    ...alumnos.map(a => a.comprobante_inscripcion_url),
    ...(inscripciones || []).map(i => i.comprobante_url),
  ]
    .map(cloudinaryAsset)
    .filter((a): a is NonNullable<ReturnType<typeof cloudinaryAsset>> => a !== null)

  await Promise.allSettled(
    assets.map(a => cloudinary.uploader.destroy(a.publicId, { resource_type: a.resourceType }))
  )

  revalidatePath('/dashboard')
  return { eliminados: encontrados.length, cuentas }
}

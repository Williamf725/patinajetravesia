import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { Alumno, Asistencia, Inscripcion, Plan } from '@/types/database';

export type AlumnoReporte = Alumno & {
  inscripcion_pagada?: boolean | null;
  fecha_pago_inscripcion?: string | null;
  fecha_vencimiento_seguro?: string | null;
  comprobante_inscripcion_url?: string | null;
  comprobante_inscripcion_pendiente?: boolean | null;
  tipo_pago_inscripcion?: string | null;
  plan_inscripcion_id?: string | null;
  nfc_uid?: string | null;
};

export type AsistenciaReporte = Asistencia & {
  dia_clase?: string | null;
};

export type RegistroQRReporte = {
  id: string;
  alumno_id: string;
  fecha: string;
  dia_clase: string | null;
  created_at: string;
};

export type InscripcionReporte = Inscripcion & {
  fecha_inscripcion?: string | null;
  fecha_inicio?: string | null;
  fecha_fin?: string | null;
};

export type PagoReporte = {
  id: string;
  alumno_id: string;
  mes: string;
  anio: number;
  clases_tomadas: number;
  valor_por_clase: number;
  abonos: { monto: number; fecha: string }[] | null;
  observaciones: string | null;
  created_at: string;
  updated_at: string;
};

type ValorCelda = string | number | boolean | null | undefined;

const TIPOS_DOCUMENTO: Record<string, string> = {
  cedula_ciudadania: 'Cédula de ciudadanía',
  tarjeta_identidad: 'Tarjeta de identidad',
  pasaporte: 'Pasaporte',
  nit: 'NIT',
};

const siNo = (valor: boolean | null | undefined) => valor ? 'Sí' : 'No';
const texto = (valor: string | null | undefined) => valor || '';

const fecha = (valor: string | null | undefined) => {
  if (!valor) return '';
  const soloFecha = valor.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (soloFecha) return `${soloFecha[3]}/${soloFecha[2]}/${soloFecha[1]}`;
  const parsed = new Date(valor);
  return Number.isNaN(parsed.getTime())
    ? valor
    : parsed.toLocaleString('es-CO', {
        timeZone: 'America/Bogota',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit',
      });
};

const hora = (valor: string) => {
  const parsed = new Date(valor);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleString('es-CO', {
    timeZone: 'America/Bogota',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
};

function crearHoja(
  encabezados: string[],
  filas: ValorCelda[][],
  monedas: string[] = [],
  anchos: Record<string, number> = {},
) {
  const hoja = XLSX.utils.aoa_to_sheet([encabezados, ...filas]);
  hoja['!cols'] = encabezados.map((encabezado, columna) => {
    const mayorContenido = filas.reduce((maximo, fila) =>
      Math.max(maximo, String(fila[columna] ?? '').length), encabezado.length);
    return { wch: anchos[encabezado] || Math.min(Math.max(mayorContenido + 2, 11), 42) };
  });
  hoja['!rows'] = [{ hpt: 26 }];
  if (filas.length > 0) {
    hoja['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: filas.length, c: encabezados.length - 1 } }) };
  }
  monedas.forEach(moneda => {
    const columna = encabezados.indexOf(moneda);
    if (columna < 0) return;
    filas.forEach((_, fila) => {
      const celda = hoja[XLSX.utils.encode_cell({ r: fila + 1, c: columna })];
      if (celda && typeof celda.v === 'number') celda.z = '$ #,##0';
    });
  });
  return hoja;
}

const partesNacimiento = (valor: string | null | undefined) => {
  const partes = valor?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return {
    dia: partes?.[3] || '',
    mes: partes?.[2] || '',
    anio: partes?.[1] || '',
  };
};

function filasAlumnos(alumnos: AlumnoReporte[], planes: Plan[]) {
  return alumnos.map(a => {
    const planInscripcion = planes.find(p => p.id === a.plan_inscripcion_id);
    const nacimiento = partesNacimiento(a.fecha_nacimiento);
    return [
      a.id, a.numero_alumno, texto(a.nombre), texto(a.apellido), a.nombre_completo,
      texto(a.email), TIPOS_DOCUMENTO[texto(a.tipo_documento)] || texto(a.tipo_documento),
      texto(a.numero_documento), texto(a.telefono), fecha(a.fecha_nacimiento),
      nacimiento.dia, nacimiento.mes, nacimiento.anio,
      siNo(a.perfil_completo), siNo(a.activo), fecha(a.created_at),
      planInscripcion?.nombre || '', texto(a.plan_inscripcion_id),
      siNo(a.inscripcion_pagada), fecha(a.fecha_pago_inscripcion),
      fecha(a.fecha_vencimiento_seguro), texto(a.tipo_pago_inscripcion),
      siNo(a.comprobante_inscripcion_pendiente), texto(a.comprobante_inscripcion_url),
      texto(a.nfc_uid),
    ];
  });
}

const ENCABEZADOS_ALUMNOS = [
  'ID interno', 'Nº alumno', 'Nombre', 'Apellido', 'Nombre completo', 'Correo',
  'Tipo de documento', 'Número de documento', 'Teléfono', 'Fecha de nacimiento (día/mes/año)',
  'Día nacimiento', 'Mes nacimiento', 'Año nacimiento',
  'Perfil completo', 'Activo', 'Fecha de registro', 'Plan de inscripción', 'ID plan de inscripción',
  'Inscripción pagada', 'Fecha pago inscripción', 'Vencimiento del seguro',
  'Tipo pago inscripción', 'Comprobante pendiente', 'URL comprobante inscripción', 'UID NFC',
];

function agregarHojaAlumnos(libro: XLSX.WorkBook, alumnos: AlumnoReporte[], planes: Plan[]) {
  const hoja = crearHoja(ENCABEZADOS_ALUMNOS, filasAlumnos(alumnos, planes), [], {
    'ID interno': 38, 'Nombre completo': 32, 'Correo': 30, 'Número de documento': 22,
    'Fecha de nacimiento (día/mes/año)': 32, 'ID plan de inscripción': 38,
    'URL comprobante inscripción': 42, 'UID NFC': 24,
  });
  XLSX.utils.book_append_sheet(libro, hoja, 'Información alumnos');
}

export function descargarAsistenciaExcel({
  alumnos,
  asistencia,
  registrosQR,
  fechas,
  planes,
  nombreArchivo,
}: {
  alumnos: AlumnoReporte[];
  asistencia: AsistenciaReporte[];
  registrosQR: RegistroQRReporte[];
  fechas: Date[];
  planes: Plan[];
  nombreArchivo: string;
}) {
  const libro = XLSX.utils.book_new();
  agregarHojaAlumnos(libro, alumnos, planes);
  const alumnosPorId = new Map(alumnos.map(a => [a.id, a]));
  const encabezadosFechas = fechas.map(f => format(f, 'EEE dd/MM/yyyy', { locale: es }).toUpperCase());

  const plantilla = alumnos.map(a => {
    const registros = fechas.map(f => {
      const fechaStr = format(f, 'yyyy-MM-dd');
      const oficial = asistencia.find(x => x.alumno_id === a.id && x.fecha === fechaStr);
      if (oficial) return oficial.presente ? 'PRESENTE' : 'AUSENTE';
      return registrosQR.some(q => q.alumno_id === a.id && q.fecha === fechaStr) ? 'PENDIENTE QR' : '';
    });
    return [
      a.numero_alumno, a.nombre_completo, texto(a.numero_documento), texto(a.telefono),
      ...registros,
      asistencia.filter(x => x.alumno_id === a.id && x.presente).length,
    ];
  });

  XLSX.utils.book_append_sheet(
    libro,
    crearHoja(
      ['Nº alumno', 'Nombre completo', 'Número de documento', 'Teléfono', ...encabezadosFechas, 'Total presentes'],
      plantilla,
      [],
      { 'Nombre completo': 32, 'Número de documento': 22 },
    ),
    'Plantilla asistencia',
  );

  const claves = new Set<string>();
  const detalle: ValorCelda[][] = [];
  registrosQR.forEach(q => {
    const clave = `${q.alumno_id}-${q.fecha}`;
    claves.add(clave);
    const a = alumnosPorId.get(q.alumno_id);
    const oficial = asistencia.find(x => x.alumno_id === q.alumno_id && x.fecha === q.fecha && x.presente);
    detalle.push([
      a?.numero_alumno || '', a?.nombre_completo || 'Alumno no disponible', texto(a?.numero_documento),
      fecha(q.fecha), q.dia_clase || '', hora(q.created_at), 'QR', oficial ? 'CONFIRMADA' : 'PENDIENTE',
    ]);
  });
  asistencia.forEach(x => {
    const clave = `${x.alumno_id}-${x.fecha}`;
    if (claves.has(clave)) return;
    const a = alumnosPorId.get(x.alumno_id);
    detalle.push([
      a?.numero_alumno || '', a?.nombre_completo || 'Alumno no disponible', texto(a?.numero_documento),
      fecha(x.fecha), x.dia_clase || '', hora(x.created_at), 'Planilla', x.presente ? 'CONFIRMADA' : 'AUSENTE',
    ]);
  });
  detalle.sort((a, b) => String(a[3]).localeCompare(String(b[3])) || String(a[1]).localeCompare(String(b[1])));
  XLSX.utils.book_append_sheet(libro, crearHoja(
    ['Nº alumno', 'Nombre completo', 'Número de documento', 'Fecha', 'Día', 'Fecha y hora de registro', 'Origen', 'Estado'],
    detalle,
    [],
    { 'Nombre completo': 32, 'Fecha y hora de registro': 23 },
  ), 'Detalle asistencia');

  const resumen = fechas.map(f => {
    const fechaStr = format(f, 'yyyy-MM-dd');
    const qr = registrosQR.filter(q => q.fecha === fechaStr).length;
    const oficiales = asistencia.filter(x => x.fecha === fechaStr && x.presente).length;
    return [
      fecha(fechaStr), format(f, 'EEEE', { locale: es }), qr, oficiales, Math.max(qr - oficiales, 0),
      qr >= 4 ? 'CONFIRMADA' : qr > 0 ? 'PENDIENTE (mínimo 4)' : oficiales > 0 ? 'REGISTRO MANUAL' : 'SIN REGISTROS',
    ];
  }).filter(fila => fila[2] !== 0 || fila[3] !== 0);
  XLSX.utils.book_append_sheet(libro, crearHoja(
    ['Fecha', 'Día', 'Registros QR', 'Asistencias confirmadas', 'Pendientes', 'Estado de la clase'], resumen,
  ), 'Resumen diario');

  XLSX.writeFile(libro, nombreArchivo);
}

export function descargarPagosExcel({
  alumnos,
  inscripciones,
  planes,
  pagos,
  mes,
  anio,
}: {
  alumnos: AlumnoReporte[];
  inscripciones: InscripcionReporte[];
  planes: Plan[];
  pagos: PagoReporte[];
  mes: string;
  anio: number;
}) {
  const libro = XLSX.utils.book_new();
  agregarHojaAlumnos(libro, alumnos, planes);
  const alumnosPorId = new Map(alumnos.map(a => [a.id, a]));

  const filasPagos = alumnos.map(a => {
    const insc = inscripciones.find(i => i.alumno_id === a.id);
    const total = insc?.plan?.precio || planes.find(p => p.id === insc?.plan_id)?.precio || 0;
    const pagado = insc?.total_pagado || 0;
    const estado = !insc?.plan_id ? 'Sin plan' : pagado >= total && total > 0 ? 'Pagado' : pagado > 0 ? 'Abono' : 'Pendiente';
    return [
      a.numero_alumno, a.nombre_completo, TIPOS_DOCUMENTO[texto(a.tipo_documento)] || texto(a.tipo_documento),
      texto(a.numero_documento), texto(a.telefono), texto(a.email), mes, anio,
      insc?.plan?.nombre || planes.find(p => p.id === insc?.plan_id)?.nombre || 'Sin plan',
      insc?.plan?.clases_incluidas || planes.find(p => p.id === insc?.plan_id)?.clases_incluidas || 0,
      insc?.clases_usadas || 0, total, pagado, total - pagado, estado,
      siNo(insc?.comprobante_verificado), texto(insc?.comprobante_url), fecha(insc?.fecha_inscripcion || insc?.created_at),
      fecha(insc?.fecha_aprobacion), fecha(insc?.fecha_vencimiento), fecha(insc?.fecha_inicio), fecha(insc?.fecha_fin),
      texto(insc?.observaciones),
    ];
  });
  XLSX.utils.book_append_sheet(libro, crearHoja(
    ['Nº alumno', 'Nombre completo', 'Tipo de documento', 'Número de documento', 'Teléfono', 'Correo',
      'Mes', 'Año', 'Plan', 'Clases incluidas', 'Clases usadas', 'Total a pagar', 'Total pagado', 'Saldo',
      'Estado', 'Comprobante verificado', 'URL comprobante', 'Fecha de inscripción', 'Fecha de aprobación',
      'Vencimiento', 'Fecha de inicio', 'Fecha de fin', 'Observaciones'],
    filasPagos,
    ['Total a pagar', 'Total pagado', 'Saldo'],
    { 'Nombre completo': 32, 'Correo': 30, 'URL comprobante': 42, 'Observaciones': 40 },
  ), 'Planilla pagos');

  const abonos: ValorCelda[][] = [];
  pagos.forEach(p => {
    const a = alumnosPorId.get(p.alumno_id);
    (p.abonos || []).forEach(abono => abonos.push([
      a?.numero_alumno || '', a?.nombre_completo || 'Alumno no disponible', texto(a?.numero_documento),
      p.mes, p.anio, abono.monto, fecha(abono.fecha), p.clases_tomadas, p.valor_por_clase, texto(p.observaciones),
    ]));
  });
  XLSX.utils.book_append_sheet(libro, crearHoja(
    ['Nº alumno', 'Nombre completo', 'Número de documento', 'Mes', 'Año', 'Monto del abono',
      'Fecha del abono', 'Clases tomadas', 'Valor por clase', 'Observaciones'],
    abonos,
    ['Monto del abono', 'Valor por clase'],
    { 'Nombre completo': 32, 'Observaciones': 40 },
  ), 'Detalle abonos');

  XLSX.writeFile(libro, `Travesia_Pagos_${mes}_${anio}.xlsx`);
}

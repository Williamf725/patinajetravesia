'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  getDay,
  addMonths,
  subMonths,
} from 'date-fns';
import { es } from 'date-fns/locale';
import { Plus, Save, Download, Trash2, ShieldCheck, Fingerprint, Phone, User as UserIcon, X } from 'lucide-react';
import { toast } from 'sonner';
import { Alumno, Asistencia, Inscripcion, Plan } from '@/types/database';
import { ConfirmDialog, NameDialog } from './ActionDialogs';
import { descargarAsistenciaExcel, AlumnoReporte, AsistenciaReporte } from '@/lib/reportesExcel';
import { eliminarAlumnos } from '@/app/auth/actions/alumnos';
import InactivosSugerencia, { AlumnoInactivo } from './InactivosSugerencia';

const DIAS_CLASE = {
  TODOS: 'Todos',
  MARTES: 'Martes',
  MIERCOLES: 'Miércoles',
  JUEVES: 'Jueves',
  SABADO: 'Sábado'
};

const DAY_INDICES: Record<number, string> = {
  2: 'Martes',
  3: 'Miércoles',
  4: 'Jueves',
  6: 'Sábado'
};

// Extended type for modal
type AlumnoConInscripcion = Alumno & {
    inscripciones?: (Inscripcion & { plan: Plan | null })[];
};

type RegistroQR = {
  id: string;
  alumno_id: string;
  fecha: string;
  dia_clase: string | null;
  created_at: string;
};

export default function AsistenciaTab() {
  const [loading, setLoading] = useState(true);
  const [alumnos, setAlumnos] = useState<AlumnoConInscripcion[]>([]);
  const [asistencia, setAsistencia] = useState<Asistencia[]>([]);
  const [registrosQR, setRegistrosQR] = useState<RegistroQR[]>([]);
  const [mes, setMes] = useState(new Date());
  const [filtroDia, setFiltroDia] = useState('Todos');
  const [showAddModal, setShowAddModal] = useState(false);
  const [newAlumno, setNewAlumno] = useState({ nombre: '', apellido: '', email: '', tipo_documento: '', numero_documento: '', telefono: '' });
  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [alumnoModal, setAlumnoModal] = useState<AlumnoConInscripcion | null>(null);
  const [eliminarPendiente, setEliminarPendiente] = useState<{ ids: string[]; nombres: string[] } | null>(null);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [inactivos, setInactivos] = useState<AlumnoInactivo[]>([]);
  const [alumnoRenombrar, setAlumnoRenombrar] = useState<AlumnoConInscripcion | null>(null);
  const [nombreEditado, setNombreEditado] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  const supabase = createClient();

  // Alumnos con más de 1 mes de antigüedad y sin ninguna asistencia (planilla o QR) en el último mes.
  const cargarInactivos = useCallback(async (lista: AlumnoConInscripcion[]) => {
    const corte = format(subMonths(new Date(), 1), 'yyyy-MM-dd');
    const [{ data: recientes, error: e1 }, { data: recientesQR, error: e2 }] = await Promise.all([
      supabase.from('asistencia').select('alumno_id').eq('presente', true).gte('fecha', corte),
      supabase.from('asistencia_qr').select('alumno_id').gte('fecha', corte),
    ]);
    if (e1 || e2) return setInactivos([]);

    const activos = new Set([...(recientes || []), ...(recientesQR || [])].map(r => r.alumno_id));
    const candidatos = lista.filter(a =>
      !activos.has(a.id) && (!a.created_at || a.created_at.slice(0, 10) < corte)
    );
    if (candidatos.length === 0) return setInactivos([]);

    const { data: historial } = await supabase
      .from('asistencia')
      .select('alumno_id, fecha')
      .eq('presente', true)
      .in('alumno_id', candidatos.map(a => a.id))
      .order('fecha', { ascending: false });

    const ultima = new Map<string, string>();
    for (const h of historial || []) if (!ultima.has(h.alumno_id)) ultima.set(h.alumno_id, h.fecha);

    setInactivos(
      candidatos
        .map(a => ({
          id: a.id,
          numero_alumno: a.numero_alumno,
          nombre_completo: a.nombre_completo,
          ultimaAsistencia: ultima.get(a.id) || null,
        }))
        .sort((a, b) => (a.ultimaAsistencia || '').localeCompare(b.ultimaAsistencia || ''))
    );
  }, [supabase]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    const { data: alumnosData } = await supabase
        .from('alumnos')
        .select('*, inscripciones(*, plan:planes(*))')
        .order('numero_alumno');

    const inicioMes = format(startOfMonth(mes), 'yyyy-MM-dd');
    const finMes = format(endOfMonth(mes), 'yyyy-MM-dd');
    const [{ data: asistenciaData }, { data: registrosQRData }] = await Promise.all([
      supabase.from('asistencia')
        .select('*')
        .gte('fecha', inicioMes)
        .lte('fecha', finMes),
      supabase.from('asistencia_qr')
        .select('id, alumno_id, fecha, dia_clase, created_at')
        .gte('fecha', inicioMes)
        .lte('fecha', finMes),
    ]);

    const lista = (alumnosData as AlumnoConInscripcion[]) || [];
    setAlumnos(lista);
    setSeleccion(prev => new Set([...prev].filter(id => lista.some(a => a.id === id))));
    cargarInactivos(lista);
    setAsistencia((asistenciaData as Asistencia[]) || []);
    setRegistrosQR((registrosQRData as RegistroQR[]) || []);
    setLoading(false);
  }, [mes, supabase, cargarInactivos]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const fechasMes = useMemo(() => {
    const inicio = startOfMonth(mes);
    const fin = endOfMonth(mes);
    const todosLosDias = eachDayOfInterval({ start: inicio, end: fin });

    return todosLosDias.filter(dia => {
      const dayIdx = getDay(dia);
      if (filtroDia === 'Todos') return [2, 3, 4, 6].includes(dayIdx);
      if (filtroDia === 'Martes') return dayIdx === 2;
      if (filtroDia === 'Miércoles') return dayIdx === 3;
      if (filtroDia === 'Jueves') return dayIdx === 4;
      if (filtroDia === 'Sábado') return dayIdx === 6;
      return false;
    });
  }, [mes, filtroDia]);

  const toggleAsistencia = (alumnoId: string, fecha: Date) => {
    const fechaStr = format(fecha, 'yyyy-MM-dd');
    setAsistencia(prev => {
      const exists = prev.find(a => a.alumno_id === alumnoId && a.fecha === fechaStr);
      if (exists) {
        return prev.map(a => a.alumno_id === alumnoId && a.fecha === fechaStr
          ? { ...a, presente: !a.presente }
          : a);
      } else {
        return [...prev, { id: '', alumno_id: alumnoId, fecha: fechaStr, presente: true, created_at: '' }];
      }
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    const { error } = await supabase.from('asistencia').upsert(
      asistencia.map(({ alumno_id, fecha, presente }) => ({
        alumno_id,
        fecha,
        presente
      })),
      { onConflict: 'alumno_id, fecha' }
    );

    if (error) alert('Error al guardar asistencia: ' + error.message);
    else alert('Asistencia guardada con éxito');
    setIsSaving(false);
  };

  const handleUpdateAlumno = async (alumnoId: string, updates: Partial<Alumno>) => {
    const { error } = await supabase.from('alumnos').update({
        ...updates,
        nombre_completo: (updates.nombre || updates.apellido)
            ? `${updates.nombre || alumnos.find(a => a.id === alumnoId)?.nombre} ${updates.apellido || alumnos.find(a => a.id === alumnoId)?.apellido}`
            : undefined
    }).eq('id', alumnoId);

    if (error) {
        alert('Error al actualizar: ' + error.message);
    } else {
        fetchData();
    }
  };

  const handleAddAlumno = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.from('alumnos').insert({
      nombre: newAlumno.nombre,
      apellido: newAlumno.apellido,
      nombre_completo: `${newAlumno.nombre} ${newAlumno.apellido}`,
      email: newAlumno.email,
      tipo_documento: newAlumno.tipo_documento,
      numero_documento: newAlumno.numero_documento,
      telefono: newAlumno.telefono,
      perfil_completo: !!(newAlumno.tipo_documento && newAlumno.numero_documento && newAlumno.telefono)
    });

    if (error) {
      alert('Error: ' + error.message);
    } else {
      setShowAddModal(false);
      setNewAlumno({ nombre: '', apellido: '', email: '', tipo_documento: '', numero_documento: '', telefono: '' });
      fetchData();
    }
  };

  const pedirEliminar = (ids: string[]) => {
    if (ids.length === 0) return;
    const nombres = ids.map(id => alumnos.find(a => a.id === id)?.nombre_completo || '').filter(Boolean);
    setEliminarPendiente({ ids, nombres });
  };

  const toggleSeleccion = (id: string) => {
    setSeleccion(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const todosSeleccionados = alumnos.length > 0 && seleccion.size === alumnos.length;

  const handleDeleteAlumnos = async () => {
    if (!eliminarPendiente) return;
    setIsDeleting(true);
    try {
      const { eliminados } = await eliminarAlumnos(eliminarPendiente.ids);
      toast.success(eliminados === 1 ? 'Alumno eliminado' : `${eliminados} alumnos eliminados`);
      const borrados = new Set(eliminarPendiente.ids);
      setAsistencia(prev => prev.filter(a => !borrados.has(a.alumno_id)));
      setSeleccion(new Set());
      setEliminarPendiente(null);
      fetchData();
    } catch (error) {
      toast.error('No se pudo eliminar: ' + (error instanceof Error ? error.message : 'error desconocido'));
    } finally {
      setIsDeleting(false);
    }
  };

  const exportToExcel = async () => {
    setIsExporting(true);
    try {
      const inicioMes = format(startOfMonth(mes), 'yyyy-MM-dd');
      const finMes = format(endOfMonth(mes), 'yyyy-MM-dd');
      const [alumnosRes, asistenciaRes, qrRes, planesRes] = await Promise.all([
        supabase.from('alumnos').select('*').order('numero_alumno'),
        supabase.from('asistencia').select('*').gte('fecha', inicioMes).lte('fecha', finMes),
        supabase.from('asistencia_qr').select('id, alumno_id, fecha, dia_clase, created_at').gte('fecha', inicioMes).lte('fecha', finMes),
        supabase.from('planes').select('*'),
      ]);
      const error = alumnosRes.error || asistenciaRes.error || qrRes.error || planesRes.error;
      if (error) throw error;

      descargarAsistenciaExcel({
        alumnos: (alumnosRes.data || []) as AlumnoReporte[],
        asistencia: (asistenciaRes.data || []) as AsistenciaReporte[],
        registrosQR: qrRes.data || [],
        fechas: fechasMes,
        planes: (planesRes.data || []) as Plan[],
        nombreArchivo: `Travesia_Asistencia_${format(mes, 'MMMM_yyyy', { locale: es })}.xlsx`,
      });
    } catch {
      alert('No pudimos descargar la planilla. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setIsExporting(false);
    }
  };

  if (loading) return <div>Cargando planilla...</div>;

  return (
    <div className="flex flex-col gap-6">

      {/* Top Filters */}
      <div className="flex flex-wrap items-center justify-between gap-6 bg-white/5 p-6 border-b border-white/10">
        <div className="flex items-center gap-4">
           <button onClick={() => setMes(subMonths(mes, 1))} className="p-2 hover:bg-white/10 rounded">◀</button>
           <div className="text-center min-w-[150px]">
              <span className="block font-mono text-[10px] text-neon-green uppercase tracking-widest">Mes Seleccionado</span>
              <span className="font-anton text-2xl uppercase">{format(mes, 'MMMM yyyy', { locale: es })}</span>
           </div>
           <button onClick={() => setMes(addMonths(mes, 1))} className="p-2 hover:bg-white/10 rounded">▶</button>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="self-end">
            <InactivosSugerencia inactivos={inactivos} onEliminar={pedirEliminar} busy={isDeleting} />
          </div>
          <div className="flex flex-col gap-1">
             <label className="font-mono text-[10px] text-white/40 uppercase">Filtrar Día</label>
             <select
              value={filtroDia}
              onChange={(e) => setFiltroDia(e.target.value)}
              className="bg-black border border-white/20 p-2 text-sm font-mono outline-none focus:border-neon-green"
             >
               {Object.values(DIAS_CLASE).map(d => <option key={d} value={d}>{d}</option>)}
             </select>
          </div>

          <div className="flex gap-2 self-end">
            <button onClick={() => setShowAddModal(true)} className="btn-tape px-4 py-2 text-xs flex items-center gap-2">
              <Plus size={14} /> ALUMNO
            </button>
            <button
              onClick={exportToExcel}
              disabled={isExporting}
              className="bg-white text-black px-4 py-2 text-xs font-bold hover:bg-neon-green transition-colors flex items-center gap-2 disabled:opacity-50"
            >
              <Download size={14} /> {isExporting ? 'GENERANDO...' : 'EXCEL COMPLETO'}
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="bg-neon-green text-black px-4 py-2 text-xs font-bold hover:brightness-110 flex items-center gap-2"
            >
              <Save size={14} /> {isSaving ? 'GUARDANDO...' : 'GUARDAR ASISTENCIA'}
            </button>
          </div>
        </div>
      </div>

      {/* Spreadsheet Table */}
      <div className="overflow-x-auto max-h-[700px] border-4 border-white shadow-brutal">
        <table className="w-full border-collapse font-mono text-[10px]">
          <thead className="sticky top-0 z-20 bg-black">
            <tr className="border-b-2 border-white">
              <th className="p-3 text-left border-r border-white/20 w-12 sticky left-0 bg-black z-30">#</th>
              <th className="p-3 text-left border-r border-white/20 min-w-[200px] sticky left-12 bg-black z-30">ESTUDIANTE / IDENTIDAD</th>
              <th className="p-3 text-center border-r border-white/20 w-16">PERFIL</th>
              <th className="p-3 text-center border-r border-white/20 w-16">
                <input
                  type="checkbox"
                  checked={todosSeleccionados}
                  onChange={() => setSeleccion(todosSeleccionados ? new Set() : new Set(alumnos.map(a => a.id)))}
                  className="h-3.5 w-3.5 cursor-pointer accent-[#b8d300]"
                  aria-label="Seleccionar todos los alumnos"
                  title="Seleccionar todos"
                />
              </th>
              {fechasMes.map((fecha, i) => {
                const fechaStr = format(fecha, 'yyyy-MM-dd');
                const totalQR = registrosQR.filter(registro => registro.fecha === fechaStr).length;
                const claseConfirmada = totalQR >= 4;
                return (
                  <th key={i} className="p-2 text-center border-r border-white/20 min-w-[82px]">
                    <span className="text-[8px] text-white/40 block">
                      {DAY_INDICES[getDay(fecha)]?.substring(0,3)}
                    </span>
                    {format(fecha, 'dd/MM')}
                    {totalQR > 0 && (
                      <span
                        className={`block mt-1 text-[8px] ${claseConfirmada ? 'text-neon-green' : 'text-yellow-400'}`}
                        title={claseConfirmada ? 'Clase confirmada con 4 o más registros QR' : 'Clase pendiente: faltan registros para llegar a 4'}
                      >
                        QR {totalQR}/4 {claseConfirmada ? '✓' : ''}
                      </span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {alumnos.map((alumno) => (
              <tr key={alumno.id} className={`border-b border-white/10 transition-colors ${seleccion.has(alumno.id) ? 'bg-hot-pink/10' : 'hover:bg-white/5'}`}>
                <td className="p-3 border-r border-white/20 sticky left-0 bg-[#1a1a1a] z-10 text-neon-green font-bold">
                    {alumno.numero_alumno}
                </td>
                <td className="p-3 border-r border-white/20 sticky left-12 bg-[#1a1a1a] z-10">
                   <div className="flex flex-col gap-1">
                      <button
                        onClick={() => setAlumnoModal(alumno)}
                        style={{ background: 'none', border: 'none', color: '#b8d300',
                        cursor: 'pointer', fontFamily: 'Anton', fontSize: '16px',
                        textDecoration: 'underline', textUnderlineOffset: '4px', textAlign: 'left', padding: 0 }}>
                        {alumno.nombre_completo}
                      </button>
                      <div className="flex flex-wrap gap-3 text-[8px] text-white/40 font-bold uppercase">
                         <button
                           type="button"
                           className="flex items-center gap-1 cursor-pointer hover:text-white"
                           onClick={() => {
                              setNombreEditado(alumno.nombre_completo);
                              setAlumnoRenombrar(alumno);
                           }}
                           aria-label={`Editar nombre de ${alumno.nombre_completo}`}
                         >
                           <ShieldCheck size={10} /> {alumno.tipo_documento?.replace('_', ' ') || '---'}
                         </button>
                         <span className="flex items-center gap-1"><Fingerprint size={10} /> {alumno.numero_documento || '---'}</span>
                         <span className="flex items-center gap-1"><Phone size={10} /> {alumno.telefono || '---'}</span>
                      </div>
                   </div>
                </td>
                <td className="p-3 border-r border-white/20 text-center">
                    {alumno.perfil_completo ? '✅' : '⚠️'}
                </td>
                <td className="p-3 border-r border-white/20 text-center">
                  <div className="flex items-center justify-center gap-2">
                    <input
                      type="checkbox"
                      checked={seleccion.has(alumno.id)}
                      onChange={() => toggleSeleccion(alumno.id)}
                      className="h-3.5 w-3.5 cursor-pointer accent-[#b8d300]"
                      aria-label={`Seleccionar a ${alumno.nombre_completo}`}
                    />
                    <button
                      onClick={() => pedirEliminar([alumno.id])}
                      className="text-white/20 hover:text-hot-pink transition-colors"
                      aria-label={`Eliminar a ${alumno.nombre_completo}`}
                      title="Eliminar"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
                {fechasMes.map((fecha, i) => {
                  const fechaStr = format(fecha, 'yyyy-MM-dd');
                  const isPresent = asistencia.find(a => a.alumno_id === alumno.id && a.fecha === fechaStr)?.presente;
                  const pendienteQR = !isPresent && registrosQR.some(registro =>
                    registro.alumno_id === alumno.id && registro.fecha === fechaStr
                  );
                  return (
                    <td key={i} className="p-0 border-r border-white/20">
                      <button
                        onClick={() => toggleAsistencia(alumno.id, fecha)}
                        title={isPresent ? 'Asistencia confirmada' : pendienteQR ? 'Registro QR pendiente de confirmar la clase' : 'Sin asistencia'}
                        className={`w-full h-12 flex items-center justify-center transition-colors ${
                          isPresent
                            ? 'bg-neon-green/20 text-neon-green font-black text-lg'
                            : pendienteQR
                              ? 'bg-yellow-400/15 text-yellow-400 font-black text-lg'
                              : 'hover:bg-white/10 text-white/5'
                        }`}
                      >
                        {isPresent ? '●' : pendienteQR ? '◐' : '○'}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-[10px] uppercase text-white/50">
        <span className="text-neon-green">● Asistencia confirmada</span>
        <span className="text-yellow-400">◐ Registro QR pendiente</span>
        <span>○ Sin registro</span>
        <span>La clase se confirma automáticamente con 4 o más estudiantes.</span>
      </div>

      {/* Alumno Info Modal */}
      {alumnoModal && (
        <div
            className="fixed inset-0 bg-black/85 flex items-center justify-center z-[1000] p-4"
            onClick={() => setAlumnoModal(null)}
        >
            <div
                className="bg-[#111] border-[3px] border-[#b8d300] p-8 max-w-[480px] w-full relative max-h-[90vh] overflow-y-auto shadow-brutal-lg"
                onClick={e => e.stopPropagation()}
            >
                <button
                    onClick={() => setAlumnoModal(null)}
                    className="absolute top-4 right-4 bg-transparent border-none text-white text-2xl cursor-pointer hover:text-hot-pink transition-colors"
                >
                    ✕
                </button>

                <h2 className="text-[#b8d300] font-anton text-2xl mb-1 uppercase">
                    {alumnoModal.nombre_completo}
                </h2>
                <p className="text-[#ffb1c4] text-[11px] tracking-[3px] mb-6 font-mono font-bold">
                    ALUMNO #{alumnoModal.numero_alumno}
                </p>

                <div className="grid gap-3">
                    {[
                        { label: 'Email', valor: alumnoModal.email || 'No registrado' },
                        { label: 'Teléfono', valor: alumnoModal.telefono || 'No registrado' },
                        { label: 'Fecha de nacimiento', valor: alumnoModal.fecha_nacimiento
                          ? new Date(alumnoModal.fecha_nacimiento + 'T00:00:00').toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
                          : 'No registrada'
                        },
                        { label: 'Tipo documento', valor: alumnoModal.tipo_documento?.replace('_', ' ') || 'No registrado' },
                        { label: 'Nº documento', valor: alumnoModal.numero_documento || 'No registrado' },
                        { label: 'Perfil', valor: alumnoModal.perfil_completo ? '✅ Completo' : '⚠️ Incompleto' },
                        { label: 'Estado', valor: alumnoModal.activo ? '✅ Activo' : '❌ Inactivo' },
                    ].map(({ label, valor }) => (
                        <div key={label} className="flex gap-3 border-b border-[#222] pb-2 items-center">
                            <span className="text-[#666] text-[10px] tracking-[2px] min-w-[140px] uppercase font-mono">{label}</span>
                            <span className="text-white text-xs font-mono">{valor}</span>
                        </div>
                    ))}
                </div>

                {/* Plan activo logic (find plan for current period if exists) */}
                {alumnoModal.inscripciones && alumnoModal.inscripciones.length > 0 && (
                    <div className="mt-6 pt-5 border-t-2 border-[#333]">
                        <p className="text-[#ffb1c4] text-[11px] tracking-[3px] mb-4 font-mono font-bold uppercase tracking-widest">Plan Actual</p>
                        {[
                            { label: 'Plan', valor: alumnoModal.inscripciones[0].plan?.nombre },
                            { label: 'Precio', valor: `$${alumnoModal.inscripciones[0].plan?.precio?.toLocaleString('es-CO')}` },
                            { label: 'Clases', valor: `${alumnoModal.inscripciones[0].clases_usadas} / ${alumnoModal.inscripciones[0].plan?.clases_incluidas}` },
                            { label: 'Estado pago', valor: alumnoModal.inscripciones[0].estado },
                            { label: 'Vence', valor: alumnoModal.inscripciones[0].fecha_vencimiento ? format(new Date(alumnoModal.inscripciones[0].fecha_vencimiento), 'dd/MM/yyyy') : 'No definida' },
                        ].map(({ label, valor }) => (
                            <div key={label} className="flex gap-3 border-b border-[#222] pb-2 mb-2 items-center">
                                <span className="text-[#666] text-[10px] tracking-[2px] min-w-[140px] uppercase font-mono">{label}</span>
                                <span className="text-white text-xs font-mono uppercase">{valor}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
      )}

      {/* Add Alumno Modal */}
      {seleccion.size > 0 && (
        <div className="fixed bottom-6 left-1/2 z-[150] flex -translate-x-1/2 items-center gap-3 border-2 border-white bg-[#131313] py-2 pl-4 pr-2 font-mono text-xs shadow-brutal">
          <span className="text-white/70">
            {seleccion.size} seleccionado{seleccion.size === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={() => setSeleccion(new Set())}
            className="flex items-center gap-1 px-2 py-1 text-white/50 hover:text-white"
          >
            <X size={12} /> Quitar
          </button>
          <button
            type="button"
            onClick={() => pedirEliminar(Array.from(seleccion))}
            className="flex items-center gap-1.5 bg-hot-pink px-3 py-1.5 font-bold text-black hover:brightness-110"
          >
            <Trash2 size={12} /> ELIMINAR
          </button>
        </div>
      )}

      {eliminarPendiente && (
        <ConfirmDialog
          title={eliminarPendiente.ids.length === 1 ? 'Eliminar alumno' : `Eliminar ${eliminarPendiente.ids.length} alumnos`}
          description={
            (eliminarPendiente.ids.length === 1
              ? `Se eliminará a ${eliminarPendiente.nombres[0] || 'este alumno'}`
              : `Se eliminará a ${eliminarPendiente.nombres.slice(0, 3).join(', ')}${eliminarPendiente.nombres.length > 3 ? ` y ${eliminarPendiente.nombres.length - 3} más` : ''}`)
            + ' junto con su cuenta, asistencias, pagos, inscripciones y comprobantes. Esta acción no se puede deshacer.'
          }
          onCancel={() => setEliminarPendiente(null)}
          onConfirm={handleDeleteAlumnos}
          busy={isDeleting}
        />
      )}

      {alumnoRenombrar && (
        <NameDialog
          title="Editar nombre"
          value={nombreEditado}
          onChange={setNombreEditado}
          onCancel={() => setAlumnoRenombrar(null)}
          onConfirm={() => {
            const nombre = nombreEditado.trim();
            if (!nombre) return;
            handleUpdateAlumno(alumnoRenombrar.id, { nombre_completo: nombre });
            setAlumnoRenombrar(null);
          }}
        />
      )}

      {showAddModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-6 bg-black/80 backdrop-blur-sm">
          <div className="bg-[#131313] border-4 border-white p-8 max-w-md w-full shadow-brutal-lg">
            <h2 className="font-anton text-3xl uppercase mb-6 flex items-center gap-2"><UserIcon className="text-neon-green" /> Nuevo Alumno</h2>
            <form onSubmit={handleAddAlumno} className="flex flex-col gap-4">
               <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1">
                    <label className="font-mono text-[10px] text-white/40 uppercase">Nombre</label>
                    <input type="text" required value={newAlumno.nombre} onChange={e => setNewAlumno({...newAlumno, nombre: e.target.value})} className="bg-transparent border-b-2 border-white/20 p-2 outline-none focus:border-neon-green font-mono uppercase text-xs" />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="font-mono text-[10px] text-white/40 uppercase">Apellido</label>
                    <input type="text" required value={newAlumno.apellido} onChange={e => setNewAlumno({...newAlumno, apellido: e.target.value})} className="bg-transparent border-b-2 border-white/20 p-2 outline-none focus:border-neon-green font-mono uppercase text-xs" />
                  </div>
               </div>
               <div className="flex flex-col gap-1">
                 <label className="font-mono text-[10px] text-white/40 uppercase">Email</label>
                 <input type="email" value={newAlumno.email} onChange={e => setNewAlumno({...newAlumno, email: e.target.value})} className="bg-transparent border-b-2 border-white/20 p-2 outline-none focus:border-neon-green font-mono text-xs" />
               </div>
               <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1">
                    <label className="font-mono text-[10px] text-white/40 uppercase">Tipo Doc</label>
                    <select value={newAlumno.tipo_documento} onChange={e => setNewAlumno({...newAlumno, tipo_documento: e.target.value})} className="bg-black border-b-2 border-white/20 p-2 outline-none focus:border-neon-green font-mono text-xs">
                        <option value="">...</option>
                        <option value="cedula_ciudadania">CC</option>
                        <option value="tarjeta_identidad">TI</option>
                        <option value="pasaporte">Pasaporte</option>
                        <option value="nit">NIT</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="font-mono text-[10px] text-white/40 uppercase">Nº Documento</label>
                    <input type="text" value={newAlumno.numero_documento} onChange={e => setNewAlumno({...newAlumno, numero_documento: e.target.value})} className="bg-transparent border-b-2 border-white/20 p-2 outline-none focus:border-neon-green font-mono text-xs" />
                  </div>
               </div>
               <div className="flex flex-col gap-1">
                 <label className="font-mono text-[10px] text-white/40 uppercase">Teléfono</label>
                 <input type="text" value={newAlumno.telefono} onChange={e => setNewAlumno({...newAlumno, telefono: e.target.value})} className="bg-transparent border-b-2 border-white/20 p-2 outline-none focus:border-neon-green font-mono text-xs" />
               </div>
               <div className="flex gap-4 mt-6">
                 <button type="button" onClick={() => setShowAddModal(false)} className="flex-1 border border-white/20 py-3 font-mono text-xs hover:bg-white/5">CANCELAR</button>
                 <button type="submit" className="flex-1 bg-neon-green text-black font-anton text-xl py-3 hover:brightness-110">GUARDAR</button>
               </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

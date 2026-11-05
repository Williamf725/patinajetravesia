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
import { Plus, Save, Download, Trash2, ShieldCheck, Fingerprint, Phone, User as UserIcon } from 'lucide-react';
import { Alumno, Asistencia, Inscripcion, Plan } from '@/types/database';
import { ConfirmDialog, NameDialog } from './ActionDialogs';
import { descargarAsistenciaExcel, AlumnoReporte, AsistenciaReporte } from '@/lib/reportesExcel';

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
  const [alumnoEliminar, setAlumnoEliminar] = useState<AlumnoConInscripcion | null>(null);
  const [alumnoRenombrar, setAlumnoRenombrar] = useState<AlumnoConInscripcion | null>(null);
  const [nombreEditado, setNombreEditado] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  const supabase = createClient();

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

    setAlumnos((alumnosData as AlumnoConInscripcion[]) || []);
    setAsistencia((asistenciaData as Asistencia[]) || []);
    setRegistrosQR((registrosQRData as RegistroQR[]) || []);
    setLoading(false);
  }, [mes, supabase]);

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

  const handleDeleteAlumno = async () => {
    if (!alumnoEliminar) return;
    setIsDeleting(true);
    const { error } = await supabase.from('alumnos').delete().eq('id', alumnoEliminar.id);
    setIsDeleting(false);

    if (error) {
      alert('Error al eliminar: ' + error.message);
      return;
    }

    setAlumnoEliminar(null);
    fetchData();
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

        <div className="flex items-center gap-4">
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
              <th className="p-3 text-center border-r border-white/20 w-12">ELIM</th>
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
              <tr key={alumno.id} className="border-b border-white/10 hover:bg-white/5 transition-colors">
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
                  <button
                    onClick={() => setAlumnoEliminar(alumno)}
                    className="text-white/20 hover:text-hot-pink transition-colors"
                    aria-label={`Eliminar a ${alumno.nombre_completo}`}
                  >
                    <Trash2 size={14} />
                  </button>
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
      {alumnoEliminar && (
        <ConfirmDialog
          title="Eliminar alumno"
          description={`¿Estás seguro de que deseas eliminar a ${alumnoEliminar.nombre_completo}? Esta acción no se puede deshacer.`}
          onCancel={() => setAlumnoEliminar(null)}
          onConfirm={handleDeleteAlumno}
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

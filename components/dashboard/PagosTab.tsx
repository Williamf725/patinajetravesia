'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { Save, Download, Search, Eye, CheckCircle, XCircle, X, DollarSign, Users, AlertTriangle, FileText, ShieldCheck, Fingerprint, Phone } from 'lucide-react';
import { Alumno, Inscripcion, Plan } from '@/types/database';
import { savePagosChanges, updateInscripcionEstado, verifyComprobante } from '@/app/auth/actions/admin';
import { descargarPagosExcel, AlumnoReporte, InscripcionReporte } from '@/lib/reportesExcel';

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
];

const ANIOS = [2024, 2025, 2026];

export default function PagosTab() {
  const [loading, setLoading] = useState(true);
  const [alumnos, setAlumnos] = useState<Alumno[]>([]);
  const [planes, setPlanes] = useState<Plan[]>([]);
  const [inscripciones, setInscripciones] = useState<Inscripcion[]>([]);

  const [filtroMes, setFiltroMes] = useState(MESES[new Date().getMonth()]);
  const [filtroAnio, setFiltroAnio] = useState(new Date().getFullYear());
  const [filtroEstado, setFiltroEstado] = useState('Todos');
  const [search, setSearch] = useState('');
  const [selectedComprobante, setSelectedComprobante] = useState<Inscripcion | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const supabase = createClient();

  const fetchData = useCallback(async () => {
    setLoading(true);
    const { data: alumnosData } = await supabase.from('alumnos').select('*').order('numero_alumno');
    const { data: planesData } = await supabase.from('planes').select('*').order('precio', { ascending: true });
    const { data: inscData } = await supabase.from('inscripciones')
      .select('*, plan:planes(*)')
      .eq('mes', filtroMes)
      .eq('anio', filtroAnio);

    setAlumnos((alumnosData as Alumno[]) || []);
    setPlanes((planesData as Plan[]) || []);
    setInscripciones((inscData as Inscripcion[]) || []);
    setLoading(false);
  }, [filtroMes, filtroAnio, supabase]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const updateInscripcion = (alumnoId: string, field: string, value: string | number | null) => {
    setInscripciones(prev => {
      const exists = prev.find(i => i.alumno_id === alumnoId);
      if (exists) {
        return prev.map(i => {
          if (i.alumno_id === alumnoId) {
            const updated = { ...i, [field]: value };
            if (field === 'plan_id') {
              updated.plan = planes.find(p => p.id === value);
            }
            return updated;
          }
          return i;
        });
      } else {
        const selectedPlan = field === 'plan_id' ? planes.find(p => p.id === value) : planes[0];
        return [...prev, {
          id: Math.random().toString(),
          alumno_id: alumnoId,
          plan_id: selectedPlan?.id || '',
          plan: selectedPlan,
          mes: filtroMes,
          anio: filtroAnio,
          clases_usadas: field === 'clases_usadas' ? (value as number) : 0,
          total_pagado: field === 'total_pagado' ? (value as number) : 0,
          estado: 'pendiente',
          observaciones: field === 'observaciones' ? (value as string) : '',
          fecha_aprobacion: null,
          created_at: new Date().toISOString()
        } as Inscripcion];
      }
    });
  };

  const handleSave = async () => {
    if (inscripciones.length === 0) return;
    setIsSaving(true);
    try {
      const dataToSave = inscripciones.map(i => {
        const planPrice = i.plan?.precio || 0;
        let autoEstado = i.estado;
        if (i.total_pagado >= planPrice && planPrice > 0) autoEstado = 'aprobado';
        else if (i.total_pagado > 0) autoEstado = 'pendiente';

        return {
          alumno_id: i.alumno_id,
          plan_id: i.plan_id,
          mes: i.mes,
          anio: i.anio,
          clases_usadas: i.clases_usadas,
          total_pagado: i.total_pagado,
          estado: autoEstado,
          observaciones: i.observaciones
        };
      });

      await savePagosChanges(dataToSave);
      alert('Cambios guardados con éxito');
      fetchData();
    } catch (err) {
      alert('Error al guardar: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsSaving(false);
    }
  };

  const getCalculatedState = (insc: Inscripcion | undefined) => {
    if (!insc || !insc.plan_id) return { label: 'Sin plan', color: 'text-white/20', saldo: 0 };

    const total = insc.plan?.precio || 0;
    const pagado = insc.total_pagado || 0;
    const saldo = total - pagado;

    if (pagado >= total && total > 0) return { label: 'Pagado', color: 'text-neon-green', saldo };
    if (pagado > 0) return { label: 'Abono', color: 'text-yellow-400', saldo };
    return { label: 'Pendiente', color: 'text-hot-pink', saldo };
  };

  const filteredAlumnos = alumnos.filter(a => {
    const insc = inscripciones.find(i => i.alumno_id === a.id);
    const { label } = getCalculatedState(insc);

    const matchesEstado = filtroEstado === 'Todos' || label === filtroEstado;
    const matchesSearch = a.nombre_completo.toLowerCase().includes(search.toLowerCase());

    return matchesEstado && matchesSearch;
  });

  const exportExcel = async () => {
    setIsExporting(true);
    try {
      // Se vuelven a leer las tablas para no incluir cambios locales sin guardar.
      const [alumnosRes, planesRes, inscRes, pagosRes] = await Promise.all([
        supabase.from('alumnos').select('*').order('numero_alumno'),
        supabase.from('planes').select('*').order('precio', { ascending: true }),
        supabase.from('inscripciones').select('*, plan:planes(*)').eq('mes', filtroMes).eq('anio', filtroAnio),
        supabase.from('pagos').select('id, alumno_id, mes, anio, clases_tomadas, valor_por_clase, abonos, observaciones, created_at, updated_at').eq('mes', filtroMes).eq('anio', filtroAnio),
      ]);
      const error = alumnosRes.error || planesRes.error || inscRes.error || pagosRes.error;
      if (error) throw error;

      descargarPagosExcel({
        alumnos: (alumnosRes.data || []) as AlumnoReporte[],
        inscripciones: (inscRes.data || []) as InscripcionReporte[],
        planes: (planesRes.data || []) as Plan[],
        pagos: pagosRes.data || [],
        mes: filtroMes,
        anio: filtroAnio,
      });
    } catch {
      alert('No pudimos descargar la planilla de pagos. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setIsExporting(false);
    }
  };

  const stats = {
    totalRecaudado: inscripciones
      .filter(i => i.estado === 'aprobado')
      .reduce((acc, curr) => acc + (curr.total_pagado || 0), 0),
    totalPendiente: filteredAlumnos.reduce((acc, curr) => {
      const insc = inscripciones.find(i => i.alumno_id === curr.id);
      const { saldo } = getCalculatedState(insc);
      return acc + (saldo > 0 ? saldo : 0);
    }, 0),
    alumnosActivos: filteredAlumnos.filter(a => {
      const insc = inscripciones.find(i => i.alumno_id === a.id);
      return insc && insc.plan_id;
    }).length,
    comprobantesPendientes: inscripciones.filter(i => i.comprobante_url && !i.comprobante_verificado).length
  };

  return (
    <div className="space-y-6">
      {/* Financial Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#1a1a1a] border-2 border-white p-4 shadow-brutal flex items-center gap-4">
          <div className="bg-neon-green p-3 text-black">
            <DollarSign size={24} />
          </div>
          <div>
            <p className="text-[10px] text-white/40 uppercase font-mono">Recaudado ({filtroMes})</p>
            <p className="text-xl font-anton text-neon-green">${stats.totalRecaudado.toLocaleString()}</p>
          </div>
        </div>

        <div className="bg-[#1a1a1a] border-2 border-white p-4 shadow-brutal flex items-center gap-4">
          <div className="bg-hot-pink p-3 text-white">
            <AlertTriangle size={24} />
          </div>
          <div>
            <p className="text-[10px] text-white/40 uppercase font-mono">Por Cobrar</p>
            <p className="text-xl font-anton text-hot-pink">${stats.totalPendiente.toLocaleString()}</p>
          </div>
        </div>

        <div className="bg-[#1a1a1a] border-2 border-white p-4 shadow-brutal flex items-center gap-4">
          <div className="bg-white p-3 text-black">
            <Users size={24} />
          </div>
          <div>
            <p className="text-[10px] text-white/40 uppercase font-mono">Alumnos con Plan</p>
            <p className="text-xl font-anton text-white">{stats.alumnosActivos}</p>
          </div>
        </div>

        <div className="bg-[#1a1a1a] border-2 border-white p-4 shadow-brutal flex items-center gap-4">
          <div className="bg-yellow-400 p-3 text-black">
            <Eye size={24} />
          </div>
          <div>
            <p className="text-[10px] text-white/40 uppercase font-mono">Voucher x Validar</p>
            <p className="text-xl font-anton text-yellow-400">{stats.comprobantesPendientes}</p>
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 bg-[#1a1a1a] p-6 border-4 border-white shadow-brutal">
        <div className="flex flex-wrap gap-4">
          <div className="flex flex-col gap-1">
            <label className="font-mono text-[9px] text-white/40 uppercase">Mes</label>
            <select value={filtroMes} onChange={e => setFiltroMes(e.target.value)} className="bg-black border border-white/20 p-2 text-xs font-mono outline-none uppercase">
              {MESES.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="font-mono text-[9px] text-white/40 uppercase">Anio</label>
            <select value={filtroAnio} onChange={e => setFiltroAnio(Number(e.target.value))} className="bg-black border border-white/20 p-2 text-xs font-mono outline-none">
              {ANIOS.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="font-mono text-[9px] text-white/40 uppercase">Estado</label>
            <select value={filtroEstado} onChange={e => setFiltroEstado(e.target.value)} className="bg-black border border-white/20 p-2 text-xs font-mono outline-none">
              <option value="Todos">TODOS</option>
              <option value="Pagado">PAGADO</option>
              <option value="Abono">ABONO</option>
              <option value="Pendiente">PENDIENTE</option>
              <option value="Sin plan">SIN PLAN</option>
            </select>
          </div>
          <div className="flex flex-col gap-1 min-w-[200px]">
             <label className="font-mono text-[9px] text-white/40 uppercase">Buscar</label>
             <div className="flex items-center gap-2 bg-black border border-white/20 p-2">
                <Search size={14} className="text-white/20" />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="NOMBRE..."
                  className="bg-transparent outline-none text-xs font-mono uppercase w-full"
                />
             </div>
          </div>
        </div>

        <div className="flex gap-2 w-full lg:w-auto">
           <button
             onClick={exportExcel}
             disabled={isExporting}
             className="flex-1 lg:flex-none bg-white text-black px-6 py-3 text-xs font-bold hover:bg-neon-green transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
           >
              <Download size={14} /> {isExporting ? 'GENERANDO...' : 'EXCEL COMPLETO'}
           </button>
           <button onClick={handleSave} disabled={isSaving || loading} className="flex-1 lg:flex-none bg-neon-green text-black px-6 py-3 text-xs font-bold hover:brightness-110 flex items-center justify-center gap-2 disabled:opacity-50">
              <Save size={14} /> {isSaving ? 'GUARDANDO...' : 'GUARDAR CAMBIOS'}
           </button>
        </div>
      </div>

      {/* Spreadsheet Table */}
      <div className="bg-[#1a1a1a] border-4 border-white shadow-brutal overflow-x-auto">
        <table className="w-full border-collapse font-mono text-[10px] uppercase">
          <thead>
            <tr className="bg-black border-b-4 border-white text-white/60">
              <th className="p-3 text-left border-r border-white/10 sticky left-0 bg-black z-30"># / Alumno</th>
              <th className="p-3 text-center border-r border-white/10">Perfil</th>
              <th className="p-3 text-left border-r border-white/10">Plan</th>
              <th className="p-3 text-center border-r border-white/10">Incluidas</th>
              <th className="p-3 text-center border-r border-white/10">Usadas</th>
              <th className="p-3 text-center border-r border-white/10">Total</th>
              <th className="p-3 text-center border-r border-white/10">Pagado</th>
              <th className="p-3 text-center border-r border-white/10">Saldo</th>
              <th className="p-3 text-center border-r border-white/10">Estado</th>
              <th className="p-3 text-center border-r border-white/10">Comprobante</th>
              <th className="p-3 text-left border-r border-white/10">Obs</th>
              <th className="p-3 text-center">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={12} className="p-20 text-center animate-pulse text-xl font-anton">Cargando datos financieros...</td></tr>
            ) : filteredAlumnos.length === 0 ? (
              <tr><td colSpan={12} className="p-10 text-center text-white/20">No se encontraron registros</td></tr>
            ) : (
              filteredAlumnos.map((alumno) => {
                const insc = inscripciones.find(i => i.alumno_id === alumno.id);
                const { label, color, saldo } = getCalculatedState(insc);

                return (
                  <tr key={alumno.id} className="border-b border-white/10 hover:bg-white/5 transition-colors">
                    <td className="p-3 border-r border-white/10 min-w-[200px] sticky left-0 bg-[#1a1a1a] z-10">
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-2">
                            <span className="text-neon-green font-bold">#{alumno.numero_alumno}</span>
                            <p className="font-anton text-sm leading-none">{alumno.nombre_completo}</p>
                        </div>
                        <div className="flex flex-wrap gap-2 text-[7px] text-white/40 font-bold">
                            <span className="flex items-center gap-0.5"><ShieldCheck size={8} /> {alumno.tipo_documento || '---'}</span>
                            <span className="flex items-center gap-0.5"><Fingerprint size={8} /> {alumno.numero_documento || '---'}</span>
                            <span className="flex items-center gap-0.5"><Phone size={8} /> {alumno.telefono || '---'}</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 border-r border-white/10 text-center">
                        {alumno.perfil_completo ? '✅' : '⚠️'}
                    </td>
                    <td className="p-3 border-r border-white/10 min-w-[150px]">
                      <select
                        value={insc?.plan_id || ''}
                        onChange={e => updateInscripcion(alumno.id, 'plan_id', e.target.value)}
                        className="bg-black/40 border border-white/10 p-1 w-full outline-none focus:border-neon-green"
                      >
                        <option value="">SIN PLAN</option>
                        {planes.map(p => (
                          <option key={p.id} value={p.id}>{p.nombre} (${p.precio.toLocaleString()})</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-3 text-center border-r border-white/10 font-bold text-white/40">
                      {insc?.plan?.clases_incluidas || 0}
                    </td>
                    <td className="p-3 text-center border-r border-white/10">
                      <input
                        type="number"
                        value={insc?.clases_usadas || 0}
                        onChange={e => updateInscripcion(alumno.id, 'clases_usadas', Number(e.target.value))}
                        className="w-12 bg-transparent border-b border-white/10 text-center outline-none focus:border-neon-green"
                      />
                    </td>
                    <td className="p-3 text-center border-r border-white/10 font-anton text-white/60">
                      ${(insc?.plan?.precio || 0).toLocaleString()}
                    </td>
                    <td className="p-3 text-center border-r border-white/10">
                      <input
                        type="number"
                        value={insc?.total_pagado || 0}
                        onChange={e => updateInscripcion(alumno.id, 'total_pagado', Number(e.target.value))}
                        className="w-20 bg-neon-green/5 border-b border-neon-green/20 text-center outline-none focus:text-neon-green font-bold"
                      />
                    </td>
                    <td className={`p-3 text-center border-r border-white/10 font-black ${saldo > 0 ? 'text-hot-pink' : 'text-neon-green'}`}>
                      ${saldo.toLocaleString()}
                    </td>
                    <td className={`p-3 text-center border-r border-white/10 font-anton ${color}`}>
                      {label}
                    </td>
                    <td className="p-3 text-center border-r border-white/10">
                      {insc?.comprobante_url ? (
                        <div className="flex flex-col items-center gap-1">
                          {insc.comprobante_url.toLowerCase().endsWith('.pdf') ? (
                            <a
                              href={insc.comprobante_url}
                              target="_blank"
                              rel="noreferrer"
                              className="bg-white/10 text-white px-3 py-1 flex items-center gap-1 hover:bg-white/20 transition-colors text-[8px]"
                            >
                               <FileText size={10} /> PDF
                            </a>
                          ) : (
                            <button
                              onClick={() => setSelectedComprobante(insc)}
                              className="relative w-[50px] h-[50px] border border-white/20 overflow-hidden hover:border-neon-green transition-colors group"
                            >
                               {/* eslint-disable-next-line @next/next/no-img-element */}
                               <img
                                src={insc.comprobante_url}
                                alt="Mini"
                                className="object-cover w-full h-full group-hover:scale-110 transition-transform"
                               />
                               <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                  <Eye size={12} />
                               </div>
                            </button>
                          )}
                          {insc.comprobante_verificado ? (
                            <span className="text-[6px] text-neon-green font-bold">VERIFICADO</span>
                          ) : (
                            <span className="text-[6px] text-yellow-400 font-bold uppercase tracking-tighter">Por Validar</span>
                          )}
                        </div>
                      ) : (
                        <span className="text-white/20 italic text-[8px]">Sin comp.</span>
                      )}
                    </td>
                    <td className="p-3 border-r border-white/10">
                      <input
                        type="text"
                        value={insc?.observaciones || ''}
                        onChange={e => updateInscripcion(alumno.id, 'observaciones', e.target.value)}
                        placeholder="..."
                        className="w-full bg-transparent outline-none text-[9px] focus:placeholder-transparent"
                      />
                    </td>
                    <td className="p-3">
                      {insc && (
                        <div className="flex gap-1 justify-center">
                          {insc.estado !== 'aprobado' && (
                            <button
                              onClick={async () => {
                                await updateInscripcionEstado(insc.id, 'aprobado');
                                fetchData();
                              }}
                              className="p-1 bg-neon-green text-black hover:scale-110 transition-transform"
                            >
                              <CheckCircle size={12} />
                            </button>
                          )}
                          {insc.estado !== 'rechazado' && (
                            <button
                              onClick={async () => {
                                await updateInscripcionEstado(insc.id, 'rechazado');
                                fetchData();
                              }}
                              className="p-1 bg-hot-pink text-white hover:scale-110 transition-transform"
                            >
                              <XCircle size={12} />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Receipt Viewer Modal */}
      {selectedComprobante && (
        <div
          className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-4 backdrop-blur-sm"
          onClick={() => setSelectedComprobante(null)}
        >
          <div
            className="bg-[#131313] border-4 border-white max-w-4xl w-full max-h-[95vh] flex flex-col shadow-brutal relative"
            onClick={e => e.stopPropagation()}
          >
            <button
              onClick={() => setSelectedComprobante(null)}
              className="absolute -top-4 -right-4 bg-hot-pink text-white p-2 border-2 border-white hover:scale-110 transition-transform z-10"
            >
              <X size={24} />
            </button>

            <div className="p-4 border-b-2 border-white flex justify-between items-center bg-white/5">
              <h3 className="font-anton text-xl tracking-wider text-white uppercase italic">COMPROBANTE DE PAGO</h3>
              <p className="font-mono text-xs text-white/60">
                 {filtroMes.toUpperCase()} {filtroAnio}
              </p>
            </div>

            <div className="flex-1 overflow-auto p-4 flex justify-center bg-black/50">
              <img
                src={selectedComprobante.comprobante_url!}
                alt="Comprobante"
                className="max-w-full max-h-[70vh] object-contain border-2 border-white/10"
              />
            </div>

            <div className="p-6 border-t-2 border-white bg-white/5 space-y-6">
                <div className="flex flex-wrap gap-4 justify-center">
                    <a
                      href={selectedComprobante.comprobante_url!}
                      target="_blank"
                      rel="noreferrer"
                      className="px-8 py-3 border-2 border-white text-white font-anton uppercase text-sm hover:bg-white hover:text-black transition-colors"
                    >
                      Descargar
                    </a>

                    {!selectedComprobante.comprobante_verificado && (
                        <button
                          onClick={async () => {
                             await verifyComprobante(selectedComprobante.id);
                             setSelectedComprobante(null);
                             fetchData();
                          }}
                          className="px-8 py-3 bg-neon-green text-black font-anton uppercase text-sm hover:scale-105 transition-transform"
                        >
                          ✅ Marcar pago verificado
                        </button>
                    )}
                </div>

                <button
                  onClick={() => setSelectedComprobante(null)}
                  className="w-full text-center font-mono text-[10px] text-white/40 uppercase hover:text-white transition-colors"
                >
                  Cerrar
                </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

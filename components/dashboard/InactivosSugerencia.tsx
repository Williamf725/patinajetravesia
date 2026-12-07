'use client';

import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { UserMinus, X } from 'lucide-react';

export type AlumnoInactivo = {
  id: string;
  numero_alumno: number;
  nombre_completo: string;
  ultimaAsistencia: string | null;
};

const STORAGE_KEY = 'travesia:sugerencia-inactivos-oculta';

/** Huella del grupo actual: si cambian los inactivos, la sugerencia vuelve a aparecer. */
function huella(ids: string[]) {
  return [...ids].sort().join(',');
}

interface Props {
  inactivos: AlumnoInactivo[];
  onEliminar: (ids: string[]) => void;
  busy?: boolean;
}

export default function InactivosSugerencia({ inactivos, onEliminar, busy = false }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [oculta, setOculta] = useState(true);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());

  const firma = useMemo(() => huella(inactivos.map(a => a.id)), [inactivos]);

  useEffect(() => {
    setOculta(localStorage.getItem(STORAGE_KEY) === firma);
  }, [firma]);

  useEffect(() => {
    setSeleccion(new Set(inactivos.map(a => a.id)));
    setAbierto(false);
  }, [inactivos]);

  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) setAbierto(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [abierto, busy]);

  if (inactivos.length === 0 || oculta) return null;

  const ocultar = () => {
    localStorage.setItem(STORAGE_KEY, firma);
    setOculta(true);
  };

  const toggle = (id: string) => {
    setSeleccion(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const todos = seleccion.size === inactivos.length;

  return (
    <>
      <div className="inline-flex items-center rounded-full border border-yellow-400/30 bg-yellow-400/5 font-mono text-[10px] uppercase text-yellow-400/90">
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="flex items-center gap-1.5 py-1 pl-3 pr-2 hover:text-yellow-300"
          title="Revisar alumnos que llevan más de 1 mes sin asistir"
        >
          <UserMinus size={12} />
          {inactivos.length} sin asistir +1 mes · revisar
        </button>
        <button
          type="button"
          onClick={ocultar}
          className="border-l border-yellow-400/20 py-1 pl-1.5 pr-2.5 text-yellow-400/50 hover:text-white"
          aria-label="Ocultar sugerencia"
          title="Ocultar sugerencia"
        >
          <X size={11} />
        </button>
      </div>

      {abierto && (
        <div
          className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => !busy && setAbierto(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="inactivos-title"
            className="flex max-h-[85vh] w-full max-w-lg flex-col border-4 border-white bg-[#131313] shadow-brutal-lg"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/10 p-6">
              <div>
                <h2 id="inactivos-title" className="font-anton text-2xl uppercase text-white">Sin asistir hace +1 mes</h2>
                <p className="mt-1 font-mono text-[11px] text-white/50">
                  Sugerencia: desmarca a quien quieras conservar y elimina el resto.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                disabled={busy}
                className="text-white/50 hover:text-white"
                aria-label="Cerrar"
              >
                <X size={18} />
              </button>
            </div>

            <label className="flex cursor-pointer items-center gap-3 border-b border-white/10 px-6 py-3 font-mono text-[10px] uppercase text-white/60 hover:bg-white/5">
              <input
                type="checkbox"
                checked={todos}
                onChange={() => setSeleccion(todos ? new Set() : new Set(inactivos.map(a => a.id)))}
                className="h-4 w-4 accent-[#b8d300]"
              />
              {todos ? 'Desmarcar todos' : 'Marcar todos'} ({seleccion.size}/{inactivos.length})
            </label>

            <ul className="flex-1 overflow-y-auto">
              {inactivos.map(a => (
                <li key={a.id}>
                  <label className="flex cursor-pointer items-center gap-3 border-b border-white/5 px-6 py-3 hover:bg-white/5">
                    <input
                      type="checkbox"
                      checked={seleccion.has(a.id)}
                      onChange={() => toggle(a.id)}
                      className="h-4 w-4 accent-[#b8d300]"
                    />
                    <span className="w-8 font-mono text-[10px] font-bold text-neon-green">{a.numero_alumno}</span>
                    <span className="flex-1 truncate font-mono text-xs text-white">{a.nombre_completo}</span>
                    <span className="font-mono text-[10px] text-white/40">
                      {a.ultimaAsistencia
                        ? `última: ${format(new Date(a.ultimaAsistencia + 'T00:00:00'), 'd MMM yyyy', { locale: es })}`
                        : 'nunca ha asistido'}
                    </span>
                  </label>
                </li>
              ))}
            </ul>

            <div className="flex gap-3 border-t border-white/10 p-6">
              <button
                type="button"
                onClick={() => setAbierto(false)}
                disabled={busy}
                className="flex-1 border border-white/20 py-3 font-mono text-xs text-white hover:bg-white/10 disabled:opacity-50"
              >
                AHORA NO
              </button>
              <button
                type="button"
                onClick={() => onEliminar(Array.from(seleccion))}
                disabled={busy || seleccion.size === 0}
                className="flex-1 bg-hot-pink py-3 font-anton text-lg text-black hover:brightness-110 disabled:opacity-40"
              >
                ELIMINAR ({seleccion.size})
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

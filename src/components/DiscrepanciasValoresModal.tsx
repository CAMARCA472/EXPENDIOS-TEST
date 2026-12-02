import React, { useState, useMemo } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { DiscrepanciaValorItem, ValidacionManualValorDecision } from '../types';
import { calcularMultiploSuperior50 } from '../utils/billingMath';

interface DiscrepanciasValoresModalProps {
  isOpen: boolean;
  discrepancias: DiscrepanciaValorItem[];
  periodo: string;
  isProcessing?: boolean;
  onConfirmar: (decisiones: ValidacionManualValorDecision[]) => void;
  onClose: () => void;
}

interface RowSelectionState {
  accion: 'usar_calculado' | 'usar_excel' | 'manual';
  valorManualStr: string;
  observacion: string;
}

const formatCOP = (val: number | null | undefined) => {
  if (val === null || val === undefined || Number.isNaN(val)) return 'N/A';
  return `$${Number(val).toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
};

export const DiscrepanciasValoresModal: React.FC<DiscrepanciasValoresModalProps> = ({
  isOpen,
  discrepancias,
  periodo,
  isProcessing = false,
  onConfirmar,
  onClose,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [validationError, setValidationError] = useState('');

  // Estado por fila (keyed por filaNum)
  const [selections, setSelections] = useState<Record<number, RowSelectionState>>(() => {
    const initial: Record<number, RowSelectionState> = {};
    discrepancias.forEach((d) => {
      initial[d.filaNum] = {
        accion: 'usar_calculado',
        valorManualStr: String(d.netoCalculadoRedondeado50),
        observacion: '',
      };
    });
    return initial;
  });

  // Asegurar que cualquier nueva discrepancia tenga estado inicial
  const getRowState = (d: DiscrepanciaValorItem): RowSelectionState => {
    return (
      selections[d.filaNum] || {
        accion: 'usar_calculado',
        valorManualStr: String(d.netoCalculadoRedondeado50),
        observacion: '',
      }
    );
  };

  const updateRowState = (filaNum: number, patch: Partial<RowSelectionState>) => {
    setValidationError('');
    setSelections((prev) => {
      const current = prev[filaNum] || {
        accion: 'usar_calculado',
        valorManualStr: '',
        observacion: '',
      };
      return {
        ...prev,
        [filaNum]: { ...current, ...patch },
      };
    });
  };

  const applyBulkAction = (accion: 'usar_calculado' | 'usar_excel') => {
    setValidationError('');
    setSelections((prev) => {
      const next: Record<number, RowSelectionState> = { ...prev };
      discrepancias.forEach((d) => {
        const effectiveAction =
          accion === 'usar_excel' && (d.netoExcel === null || d.netoExcel === undefined)
            ? 'usar_calculado'
            : accion;
        next[d.filaNum] = {
          ...(next[d.filaNum] || { valorManualStr: String(d.netoCalculadoRedondeado50), observacion: '' }),
          accion: effectiveAction,
        };
      });
      return next;
    });
  };

  const filteredDiscrepancias = useMemo(() => {
    if (!searchTerm.trim()) return discrepancias;
    const term = searchTerm.toLowerCase();
    return discrepancias.filter(
      (d) =>
        d.municipio.toLowerCase().includes(term) ||
        (d.encargado || '').toLowerCase().includes(term) ||
        (d.cedula || '').toLowerCase().includes(term) ||
        String(d.filaNum).includes(term)
    );
  }, [discrepancias, searchTerm]);

  const computeChosenNeto = (d: DiscrepanciaValorItem): number => {
    const st = getRowState(d);
    if (st.accion === 'usar_excel' && d.netoExcel !== null && d.netoExcel !== undefined) {
      return d.netoExcel;
    }
    if (st.accion === 'manual') {
      const parsed = Number(st.valorManualStr.replace(/[^0-9.-]/g, ''));
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    }
    return d.netoCalculadoRedondeado50;
  };

  const totalFinalValidado = useMemo(() => {
    return discrepancias.reduce((acc, d) => acc + computeChosenNeto(d), 0);
  }, [discrepancias, selections]);

  if (!isOpen || !discrepancias || discrepancias.length === 0) return null;

  const handleSubmit = () => {
    const decisiones: ValidacionManualValorDecision[] = [];

    for (const d of discrepancias) {
      const st = getRowState(d);
      if (st.accion === 'manual') {
        const cleanVal = Number(st.valorManualStr.replace(/[^0-9.-]/g, ''));
        if (!Number.isFinite(cleanVal) || cleanVal < 0 || st.valorManualStr.trim() === '') {
          setValidationError(
            `Por favor ingresa un valor manual válido para la fila ${d.filaNum} (${d.municipio}).`
          );
          return;
        }
        decisiones.push({
          filaNum: d.filaNum,
          municipio: d.municipio,
          accion: 'manual',
          valorNetoManual: Math.round(cleanVal * 100) / 100,
          observacion: st.observacion.trim() || `Validado manualmente ($${cleanVal.toLocaleString('es-CO')})`,
        });
      } else if (st.accion === 'usar_excel') {
        decisiones.push({
          filaNum: d.filaNum,
          municipio: d.municipio,
          accion: 'usar_excel',
          observacion: st.observacion.trim() || 'Validado conservando valor del Excel',
        });
      } else {
        decisiones.push({
          filaNum: d.filaNum,
          municipio: d.municipio,
          accion: 'usar_calculado',
          observacion: st.observacion.trim() || 'Validado aplicando fórmula MULTIPLO.SUPERIOR(..., 50)',
        });
      }
    }

    onConfirmar(decisiones);
  };

  return (
    <div
      id="modal-discrepancias-valores"
      className="fixed inset-0 z-[75] flex items-center justify-center p-3 sm:p-5 bg-slate-950/90 backdrop-blur-md animate-in fade-in duration-200"
    >
      <div className="bg-slate-900 border border-amber-500/50 rounded-2xl max-w-6xl w-full max-h-[92vh] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-gradient-to-r from-amber-950/80 via-slate-900 to-slate-900 border-b border-amber-500/30 flex items-start justify-between gap-4">
          <div className="flex items-start space-x-3.5">
            <div className="p-2.5 bg-amber-500/15 border border-amber-400/40 rounded-xl text-amber-400 shrink-0 mt-0.5">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h3 className="text-base sm:text-lg font-extrabold text-amber-300 tracking-tight">
                  Alerta de Discrepancia en Valores — Validación Manual Requerida
                </h3>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/20 text-amber-200 border border-amber-500/40">
                  {discrepancias.length} {discrepancias.length === 1 ? 'registro por validar' : 'registros por validar'}
                </span>
                {periodo && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
                    {periodo}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                El sistema aplicó el redondeo oficial{' '}
                <code className="px-1.5 py-0.5 rounded bg-slate-950 border border-emerald-500/40 text-emerald-300 font-mono text-[11px]">
                  =MULTIPLO.SUPERIOR(REDONDEAR(I2-J2;2);50)
                </code>{' '}
                y detectó valores que no cuadran con el archivo Excel cargado. Selecciona o digita el valor definitivo para cada fila antes de guardar.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="text-slate-400 hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            title="Cancelar y cerrar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Controls & Bulk Actions Bar */}
        <div className="px-4 sm:px-5 py-3 bg-slate-950/70 border-b border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por municipio, encargado, cédula o fila..."
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-400 mr-1">Acción rápida:</span>
            <button
              type="button"
              onClick={() => applyBulkAction('usar_calculado')}
              disabled={isProcessing}
              className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center space-x-1.5 cursor-pointer transition-colors"
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Usar Fórmula (.50) en Todos</span>
            </button>
            <button
              type="button"
              onClick={() => applyBulkAction('usar_excel')}
              disabled={isProcessing}
              className="px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-300 text-xs font-bold flex items-center space-x-1.5 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Usar Valor Excel en Todos</span>
            </button>
          </div>
        </div>

        {/* Error banner */}
        {validationError && (
          <div className="mx-4 sm:mx-5 mt-3 p-3 rounded-xl bg-rose-950/70 border border-rose-600/60 text-rose-200 text-xs flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="font-semibold">{validationError}</span>
          </div>
        )}

        {/* List of Discrepant Rows */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
          {filteredDiscrepancias.map((d) => {
            const st = getRowState(d);
            const hasExcelNeto = d.netoExcel !== null && d.netoExcel !== undefined;
            const chosenNeto = computeChosenNeto(d);

            return (
              <div
                key={d.id}
                className="bg-slate-950/80 border border-slate-800 hover:border-amber-500/40 rounded-xl p-4 space-y-3 transition-colors"
              >
                {/* Row Top Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 font-mono text-[11px] font-bold">
                      Fila {d.filaNum}
                    </span>
                    <span className="text-sm font-extrabold text-slate-100">{d.municipio}</span>
                    {d.encargado && (
                      <span className="text-xs text-slate-400">
                        • {d.encargado} {d.cedula ? `(${d.cedula})` : ''}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center space-x-2">
                    <span className="text-[11px] text-slate-400">Valor final seleccionado:</span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono font-extrabold text-xs">
                      {formatCOP(chosenNeto)}
                    </span>
                  </div>
                </div>

                {/* Motivos de Alerta */}
                <div className="flex flex-wrap gap-1.5">
                  {d.motivos.map((motivo, mIdx) => (
                    <span
                      key={mIdx}
                      className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-amber-950/70 border border-amber-600/40 text-amber-200 text-[11px]"
                    >
                      <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                      <span>{motivo}</span>
                    </span>
                  ))}
                </div>

                {/* Desglose Matemático Comparativo */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                  <div className="bg-slate-900 border border-slate-800 rounded-lg p-2">
                    <div className="text-slate-400">F + G + H (Suma)</div>
                    <div className="font-mono font-bold text-slate-200 mt-0.5">
                      {formatCOP(d.pagoTotalCalculado)}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">
                      {formatCOP(d.cargoBasico)} + {formatCOP(d.admisionSipost)} + {formatCOP(d.valorVariable)}
                    </div>
                  </div>

                  <div
                    className={`rounded-lg p-2 border ${
                      d.tieneDiferenciaPagoTotal
                        ? 'bg-rose-950/30 border-rose-500/40'
                        : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className="text-slate-400">Col I: Pago Total Excel</div>
                    <div
                      className={`font-mono font-bold mt-0.5 ${
                        d.tieneDiferenciaPagoTotal ? 'text-rose-300' : 'text-slate-200'
                      }`}
                    >
                      {formatCOP(d.pagoTotalExcel)}
                    </div>
                    {d.tieneDiferenciaPagoTotal && (
                      <div className="text-[10px] text-rose-400 font-semibold">No cuadra con suma</div>
                    )}
                  </div>

                  <div
                    className={`rounded-lg p-2 border ${
                      d.tieneDiferenciaRetef
                        ? 'bg-rose-950/30 border-rose-500/40'
                        : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className="text-slate-400">Col J: Retefuente</div>
                    <div className="font-mono font-bold text-slate-200 mt-0.5">
                      Calc: {formatCOP(d.retefCalculado)}
                    </div>
                    <div
                      className={`text-[10px] font-mono ${
                        d.tieneDiferenciaRetef ? 'text-rose-300 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      Excel: {formatCOP(d.retefExcel)}
                    </div>
                  </div>

                  <div className="bg-slate-900 border border-slate-800 rounded-lg p-2">
                    <div className="text-slate-400">Neto Exacto (I - J)</div>
                    <div className="font-mono font-bold text-slate-300 mt-0.5">
                      {formatCOP(d.netoSinRedondeo)}
                    </div>
                    <div className="text-[10px] text-slate-500">Antes de redondear a .50</div>
                  </div>

                  <div className="bg-emerald-950/30 border border-emerald-500/40 rounded-lg p-2">
                    <div className="text-emerald-300 font-semibold">Fórmula .50 (Sistema)</div>
                    <div className="font-mono font-extrabold text-emerald-300 text-xs mt-0.5">
                      {formatCOP(d.netoCalculadoRedondeado50)}
                    </div>
                    <div className="text-[10px] text-emerald-400/80">MULTIPLO.SUPERIOR(;50)</div>
                  </div>

                  <div
                    className={`rounded-lg p-2 border ${
                      d.tieneDiferenciaNeto
                        ? 'bg-amber-950/40 border-amber-500/50'
                        : 'bg-slate-900 border-slate-800'
                    }`}
                  >
                    <div className="text-amber-300 font-semibold">Col K: Neto Excel</div>
                    <div className="font-mono font-extrabold text-amber-200 text-xs mt-0.5">
                      {formatCOP(d.netoExcel)}
                    </div>
                    {d.netoExcel !== null && (
                      <div className="text-[10px] font-mono text-amber-300/90">
                        Dif: {d.diferenciaNeto >= 0 ? '+' : ''}
                        {formatCOP(d.diferenciaNeto)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Controles de Validación Manual */}
                <div className="pt-1 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateRowState(d.filaNum, { accion: 'usar_calculado' })}
                      className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 border transition-all cursor-pointer ${
                        st.accion === 'usar_calculado'
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-lg'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500/50'
                      }`}
                    >
                      <Calculator className="w-3.5 h-3.5" />
                      <span>Usar Fórmula .50 ({formatCOP(d.netoCalculadoRedondeado50)})</span>
                    </button>

                    <button
                      type="button"
                      disabled={!hasExcelNeto}
                      onClick={() => updateRowState(d.filaNum, { accion: 'usar_excel' })}
                      className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 border transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        st.accion === 'usar_excel'
                          ? 'bg-sky-500 text-slate-950 border-sky-400 shadow-lg'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-sky-500/50'
                      }`}
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>
                        Usar Valor Excel ({hasExcelNeto ? formatCOP(d.netoExcel) : 'No informado'})
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        updateRowState(d.filaNum, {
                          accion: 'manual',
                          valorManualStr:
                            st.valorManualStr ||
                            String(d.netoExcel ?? d.netoCalculadoRedondeado50),
                        })
                      }
                      className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center space-x-1.5 border transition-all cursor-pointer ${
                        st.accion === 'manual'
                          ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-lg'
                          : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-500/50'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Ingresar Valor Manual</span>
                    </button>
                  </div>

                  {/* Input de valor manual cuando se selecciona "manual" */}
                  {st.accion === 'manual' && (
                    <div className="flex flex-wrap items-center gap-2 bg-amber-950/30 border border-amber-500/40 rounded-xl px-3 py-2">
                      <label className="text-[11px] font-bold text-amber-300 whitespace-nowrap">
                        Neto validado ($):
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={st.valorManualStr}
                        onChange={(e) =>
                          updateRowState(d.filaNum, { valorManualStr: e.target.value })
                        }
                        className="w-36 bg-slate-950 border border-amber-500/50 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-amber-200 focus:outline-none focus:ring-2 focus:ring-amber-400"
                        placeholder="Ej: 1398400"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const num = Number(st.valorManualStr.replace(/[^0-9.-]/g, ''));
                          if (Number.isFinite(num) && num > 0) {
                            updateRowState(d.filaNum, {
                              valorManualStr: String(calcularMultiploSuperior50(num)),
                            });
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center space-x-1 cursor-pointer transition-colors"
                        title="Redondear este valor al múltiplo superior de 50"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Redondear .50</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-4 sm:p-5 bg-slate-950 border-t border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-300">
            <span>
              Total Neto validado en los <strong>{discrepancias.length}</strong> registro(s) con alerta:{' '}
            </span>
            <span className="font-mono font-black text-emerald-400 text-sm ml-1">
              {formatCOP(totalFinalValidado)}
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isProcessing}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
            >
              Cancelar Cargue
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isProcessing}
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center space-x-2 cursor-pointer transition-colors shadow-lg disabled:opacity-60"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Procesando con Valores Validados...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Confirmar Valores Validados y Procesar Excel</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

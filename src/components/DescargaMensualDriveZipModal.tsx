import React, { useEffect, useState, useCallback } from 'react';
import {
  X,
  FolderArchive,
  Cloud,
  HardDrive,
  Download,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  FileText,
} from 'lucide-react';
import { getAccessToken, googleSignIn } from '../lib/googleAuth';

const MESES_OPCIONES = [
  'ENERO',
  'FEBRERO',
  'MARZO',
  'ABRIL',
  'MAYO',
  'JUNIO',
  'JULIO',
  'AGOSTO',
  'SEPTIEMBRE',
  'OCTUBRE',
  'NOVIEMBRE',
  'DICIEMBRE',
];

const ANIOS_OPCIONES = ['2024', '2025', '2026', '2027', '2028', '2029', '2030'];

interface ResumenMensualData {
  mes: string;
  anio: string;
  total: number;
  enS3: number;
  enDrive: number;
  enLocal: number;
  totalBytes: number;
  driveConnected: boolean;
  driveEmail?: string;
  folderPath: string;
  items: Array<{
    id: string;
    municipio: string;
    centroOperativo?: string;
    encargado: string;
    cedula: string;
    periodo: string;
    fileSizeBytes: number;
    storageLocation: 's3' | 'drive' | 'local';
    hasS3Key: boolean;
    hasDriveFile: boolean;
    driveUrl?: string;
    driveFolderPath?: string;
    archivedAt?: string;
  }>;
}

interface ArchiveSummaryResult {
  mes: string;
  anio: string;
  totalCuentas: number;
  agregadasZip: number;
  subidasDrive: number;
  yaEnDrive: number;
  eliminadasS3: number;
  totalErrores: number;
  errores: Array<{ id: string; municipio: string; error: string }>;
  driveFolderPath: string;
  driveFolderUrl?: string;
}

interface DescargaMensualDriveZipModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMes?: string;
  initialAnio?: string;
  onCompleted?: () => void;
}

function decodeBase64Json<T>(b64: string): T | null {
  try {
    const binaryStr = atob(b64);
    const bytes = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    const decoded = new TextDecoder('utf-8').decode(bytes);
    return JSON.parse(decoded) as T;
  } catch {
    return null;
  }
}

export const DescargaMensualDriveZipModal: React.FC<DescargaMensualDriveZipModalProps> = ({
  isOpen,
  onClose,
  initialMes,
  initialAnio,
  onCompleted,
}) => {
  const [mes, setMes] = useState<string>(() => {
    const clean = String(initialMes || '').trim().toUpperCase();
    return MESES_OPCIONES.includes(clean) ? clean : 'JULIO';
  });
  const [anio, setAnio] = useState<string>(() => {
    const clean = String(initialAnio || '').trim();
    return ANIOS_OPCIONES.includes(clean) ? clean : String(new Date().getFullYear());
  });

  const [resumen, setResumen] = useState<ResumenMensualData | null>(null);
  const [loadingResumen, setLoadingResumen] = useState<boolean>(false);
  const [connectingDrive, setConnectingDrive] = useState<boolean>(false);
  const [processing, setProcessing] = useState<boolean>(false);
  const [confirmedCleanup, setConfirmedCleanup] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [resultSummary, setResultSummary] = useState<ArchiveSummaryResult | null>(null);
  const [driveTokenClient, setDriveTokenClient] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const cleanMes = String(initialMes || '').trim().toUpperCase();
      if (MESES_OPCIONES.includes(cleanMes)) setMes(cleanMes);
      const cleanAnio = String(initialAnio || '').trim();
      if (ANIOS_OPCIONES.includes(cleanAnio)) setAnio(cleanAnio);
      setConfirmedCleanup(false);
      setErrorMsg('');
      setResultSummary(null);
    }
  }, [isOpen, initialMes, initialAnio]);

  const fetchResumen = useCallback(async () => {
    if (!isOpen) return;
    setLoadingResumen(true);
    setErrorMsg('');
    try {
      const res = await fetch(
        `/api/admin/cuentas-cargadas/resumen-mensual?mes=${encodeURIComponent(mes)}&anio=${encodeURIComponent(anio)}`
      );
      const data = await res.json();
      if (res.ok && data.success) {
        setResumen(data.data);
      } else {
        setErrorMsg(data.message || 'No se pudo consultar el resumen mensual.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error de conexión consultando el resumen mensual.');
    } finally {
      setLoadingResumen(false);
    }
  }, [isOpen, mes, anio]);

  useEffect(() => {
    if (isOpen) {
      fetchResumen();
      getAccessToken(false)
        .then((tok) => {
          if (tok) setDriveTokenClient(tok);
        })
        .catch(() => {});
    }
  }, [isOpen, fetchResumen]);

  const handleConnectDrive = async () => {
    setConnectingDrive(true);
    setErrorMsg('');
    try {
      const auth = await googleSignIn();
      if (auth?.accessToken) {
        setDriveTokenClient(auth.accessToken);
        await fetchResumen();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo conectar Google Drive.');
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleExecuteArchiveAndDownload = async () => {
    if (!resumen || resumen.total === 0) return;
    setProcessing(true);
    setErrorMsg('');
    setResultSummary(null);

    try {
      let tokenToSend = driveTokenClient;
      if (!tokenToSend) {
        try {
          tokenToSend = await getAccessToken(false);
        } catch {}
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (tokenToSend) {
        headers['x-google-access-token'] = tokenToSend;
      }

      const res = await fetch('/api/admin/cuentas-cargadas/archivar-y-descargar-mes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          mes,
          anio,
          googleAccessToken: tokenToSend || undefined,
          deleteFromS3: true,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        if (res.status === 428 || errData?.needsGoogleDriveAuth) {
          setErrorMsg(
            errData?.message ||
              'Conecta tu cuenta de Google Drive primero. No se borró ningún archivo de AWS S3.'
          );
          return;
        }
        setErrorMsg(
          errData?.message ||
            `No se pudo completar el archivado y descarga (HTTP ${res.status}). No se eliminó ningún archivo de AWS S3.`
        );
        return;
      }

      const summaryHeader = res.headers.get('x-archive-summary');
      const parsedSummary = summaryHeader ? decodeBase64Json<ArchiveSummaryResult>(summaryHeader) : null;

      const zipBlob = await res.blob();
      const downloadUrl = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = `Cuentas_Firmadas_${mes}_${anio}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 3000);

      if (parsedSummary) {
        setResultSummary(parsedSummary);
      }

      setConfirmedCleanup(false);
      await fetchResumen();
      if (onCompleted) onCompleted();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error de conexión durante el archivado en Google Drive y descarga ZIP.');
    } finally {
      setProcessing(false);
    }
  };

  if (!isOpen) return null;

  const isDriveReady = Boolean(resumen?.driveConnected || driveTokenClient);
  const totalKb = resumen ? Math.max(0, Math.round((resumen.totalBytes || 0) / 1024)) : 0;
  const totalMbLabel = totalKb >= 1024 ? `${(totalKb / 1024).toFixed(2)} MB` : `${totalKb} KB`;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-800 bg-slate-950/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <FolderArchive className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-100">
                Archivar en Google Drive y Descargar Cuentas del Mes
              </h3>
              <p className="text-xs text-slate-400">
                Respalda cada PDF en Drive, descarga el ZIP por expendio y libera AWS S3 sin duplicar archivos.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={processing}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Selector de Mes y Año */}
          <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-xs font-bold text-slate-300 uppercase tracking-wide">Periodo:</span>
              <select
                value={mes}
                disabled={processing}
                onChange={(e) => {
                  setMes(e.target.value);
                  setConfirmedCleanup(false);
                  setResultSummary(null);
                }}
                className="bg-slate-900 border border-slate-700 text-slate-100 font-bold rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
              >
                {MESES_OPCIONES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <select
                value={anio}
                disabled={processing}
                onChange={(e) => {
                  setAnio(e.target.value);
                  setConfirmedCleanup(false);
                  setResultSummary(null);
                }}
                className="bg-slate-900 border border-slate-700 text-slate-100 font-bold rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500 cursor-pointer"
              >
                {ANIOS_OPCIONES.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={loadingResumen || processing}
                onClick={fetchResumen}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 cursor-pointer"
                title="Actualizar resumen"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingResumen ? 'animate-spin text-emerald-400' : ''}`} />
              </button>
            </div>

            {/* Estado Google Drive */}
            <div className="flex items-center gap-2">
              {isDriveReady ? (
                <div className="text-xs text-emerald-300 font-semibold flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-1 rounded-lg">
                  <Cloud className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Drive conectado{resumen?.driveEmail ? ` (${resumen.driveEmail})` : ''}</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleConnectDrive}
                  disabled={connectingDrive || processing}
                  className="px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {connectingDrive ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5" />
                  )}
                  <span>{connectingDrive ? 'Conectando...' : 'Conectar Google Drive'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Resumen de Métricas */}
          {loadingResumen ? (
            <div className="py-10 flex flex-col items-center justify-center space-y-2 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
              <span className="text-xs">Consultando cuentas firmadas de {mes} {anio}...</span>
            </div>
          ) : resumen ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Total del Mes</span>
                  <span className="text-xl font-black text-slate-100">{resumen.total}</span>
                  <span className="text-[10px] text-slate-500 block">{totalMbLabel} aprox.</span>
                </div>
                <div className="bg-slate-950 border border-amber-500/30 rounded-xl p-3">
                  <span className="text-[10px] uppercase font-bold text-amber-400 block">En AWS S3</span>
                  <span className="text-xl font-black text-amber-300">{resumen.enS3}</span>
                  <span className="text-[10px] text-slate-400 block">A liberar tras Drive</span>
                </div>
                <div className="bg-slate-950 border border-sky-500/30 rounded-xl p-3">
                  <span className="text-[10px] uppercase font-bold text-sky-400 block">Ya en Drive</span>
                  <span className="text-xl font-black text-sky-300">{resumen.enDrive}</span>
                  <span className="text-[10px] text-slate-400 block">Listas para ZIP</span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-3">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">En Servidor</span>
                  <span className="text-xl font-black text-slate-200">{resumen.enLocal}</span>
                  <span className="text-[10px] text-slate-500 block">Se migran a Drive</span>
                </div>
              </div>

              {/* Carpeta destino en Google Drive */}
              <div className="bg-sky-950/30 border border-sky-800/50 rounded-xl p-3 text-xs flex items-start space-x-2.5">
                <Cloud className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-bold text-sky-200">Carpeta destino en Google Drive:</div>
                  <div className="font-mono text-[11px] text-sky-300">{resumen.folderPath}</div>
                  <div className="text-[11px] text-slate-400">
                    El ZIP se entregará ordenado por Centro Operativo (Arauca, Bucaramanga, Cúcuta, San Gil, Valledupar) y municipio A–Z.
                  </div>
                </div>
              </div>

              {/* Lista resumida de cuentas del mes */}
              {resumen.total > 0 ? (
                <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950/60">
                  <div className="px-3.5 py-2 border-b border-slate-800 flex items-center justify-between text-[11px] font-bold text-slate-300 bg-slate-950">
                    <span>Cuentas firmadas incluidas ({resumen.total})</span>
                    <span className="text-slate-500 font-normal">1 PDF OCR por expendio</span>
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/70">
                    {resumen.items.map((it) => (
                      <div key={it.id} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center space-x-2 min-w-0">
                          <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <div className="truncate">
                            <span className="font-bold text-slate-100">{it.municipio}</span>
                            {it.centroOperativo && (
                              <span className="text-[10px] text-slate-500 ml-1.5">({it.centroOperativo})</span>
                            )}
                            <span className="block text-[10px] text-slate-400 truncate">
                              {it.encargado} • C.C. {it.cedula}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[10px] font-bold">
                          {it.fileSizeBytes > 0 && (
                            <span className="text-slate-400 font-mono">
                              {Math.max(1, Math.round(it.fileSizeBytes / 1024))} KB
                            </span>
                          )}
                          {it.hasS3Key ? (
                            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-1">
                              <HardDrive className="w-3 h-3" />
                              <span>AWS S3</span>
                            </span>
                          ) : it.hasDriveFile ? (
                            <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 flex items-center gap-1">
                              <Cloud className="w-3 h-3" />
                              <span>Drive</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                              Local
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-xl border border-dashed border-slate-800 text-center text-xs text-slate-400">
                  No hay cuentas de cobro firmadas cargadas para <strong className="text-slate-200">{mes} {anio}</strong>.
                </div>
              )}

              {/* Advertencia y confirmación explícita antes de liberar AWS S3 */}
              {resumen.total > 0 && (
                <div className="bg-amber-950/35 border border-amber-700/50 rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-start space-x-2 text-xs text-amber-200">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <span className="font-bold block">Protección Cero Pérdida antes de borrar de AWS S3:</span>
                      <p className="text-[11px] text-amber-200/90 leading-relaxed">
                        El sistema subirá primero cada PDF a Google Drive, verificará el ID confirmado de Drive y empaquetará el ZIP. Solo los archivos confirmados en Drive se eliminarán de AWS S3. Si algún archivo falla al subir, permanecerá intacto en S3. Después del borrado podrás seguir viéndolos desde la app trayéndolos desde Google Drive.
                      </p>
                    </div>
                  </div>
                  <label className="flex items-start space-x-2.5 text-xs text-slate-200 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={confirmedCleanup}
                      disabled={processing}
                      onChange={(e) => setConfirmedCleanup(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-amber-600 bg-slate-900 text-emerald-500 focus:ring-emerald-500 cursor-pointer"
                    />
                    <span className="font-semibold">
                      Confirmo respaldar en Google Drive ({anio}/{mes}), descargar el ZIP y eliminar de AWS S3 los {resumen.enS3} archivo(s) respaldados.
                    </span>
                  </label>
                </div>
              )}
            </>
          ) : null}

          {/* Resultado exitoso */}
          {resultSummary && (
            <div className="bg-emerald-950/40 border border-emerald-700/60 rounded-xl p-4 space-y-2.5 text-xs">
              <div className="flex items-center space-x-2 text-emerald-300 font-bold">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Proceso completado para {resultSummary.mes} {resultSummary.anio} — ZIP descargado
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className="bg-slate-950/70 rounded-lg p-2 border border-emerald-800/40">
                  <span className="text-slate-400 block">En el ZIP</span>
                  <strong className="text-emerald-300 text-sm">{resultSummary.agregadasZip} PDF(s)</strong>
                </div>
                <div className="bg-slate-950/70 rounded-lg p-2 border border-emerald-800/40">
                  <span className="text-slate-400 block">Subidas a Drive</span>
                  <strong className="text-sky-300 text-sm">{resultSummary.subidasDrive}</strong>
                </div>
                <div className="bg-slate-950/70 rounded-lg p-2 border border-emerald-800/40">
                  <span className="text-slate-400 block">Liberadas en S3</span>
                  <strong className="text-amber-300 text-sm">{resultSummary.eliminadasS3}</strong>
                </div>
                <div className="bg-slate-950/70 rounded-lg p-2 border border-emerald-800/40">
                  <span className="text-slate-400 block">Errores</span>
                  <strong className={`text-sm ${resultSummary.totalErrores > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {resultSummary.totalErrores}
                  </strong>
                </div>
              </div>
              {resultSummary.driveFolderUrl && (
                <a
                  href={resultSummary.driveFolderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center space-x-1.5 text-sky-300 hover:text-sky-200 font-bold underline pt-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir carpeta {resultSummary.driveFolderPath} en Google Drive</span>
                </a>
              )}
              {resultSummary.errores.length > 0 && (
                <div className="pt-2 border-t border-emerald-800/40 space-y-1 text-rose-300 text-[11px]">
                  <span className="font-bold block">Cuentas con error (conservadas intactas en AWS S3):</span>
                  {resultSummary.errores.map((e, i) => (
                    <div key={i}>
                      • {e.municipio}: {e.error}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Error banner */}
          {errorMsg && (
            <div className="bg-rose-950/50 border border-rose-700/60 text-rose-200 rounded-xl p-3 text-xs flex items-start space-x-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-950/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={processing}
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-40"
          >
            Cerrar
          </button>

          <button
            type="button"
            disabled={
              processing ||
              loadingResumen ||
              !resumen ||
              resumen.total === 0 ||
              !isDriveReady ||
              !confirmedCleanup
            }
            onClick={handleExecuteArchiveAndDownload}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shadow-lg flex items-center space-x-2 cursor-pointer transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {processing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Archivando en Drive y generando ZIP...</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>Guardar en Drive, Descargar ZIP y Liberar S3</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

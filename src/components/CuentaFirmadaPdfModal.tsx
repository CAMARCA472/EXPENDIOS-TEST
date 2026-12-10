import React, { useEffect, useState, useCallback } from 'react';
import {
  X,
  FileText,
  Download,
  ExternalLink,
  Cloud,
  HardDrive,
  Search,
  Copy,
  Check,
  RefreshCw,
  AlertTriangle,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { CuentaCargadaExpendio } from '../types';
import { getAccessToken, googleSignIn } from '../lib/googleAuth';

interface CuentaFirmadaPdfModalProps {
  isOpen: boolean;
  onClose: () => void;
  cuenta: CuentaCargadaExpendio | null;
  title?: string;
  allowDriveConnect?: boolean;
}

export const CuentaFirmadaPdfModal: React.FC<CuentaFirmadaPdfModalProps> = ({
  isOpen,
  onClose,
  cuenta,
  title,
  allowDriveConnect = false,
}) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [contentType, setContentType] = useState<string>('application/pdf');
  const [resolvedSource, setResolvedSource] = useState<'s3' | 'drive' | 'local' | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [needsDriveAuth, setNeedsDriveAuth] = useState<boolean>(false);
  const [connectingDrive, setConnectingDrive] = useState<boolean>(false);
  const [showOcrPanel, setShowOcrPanel] = useState<boolean>(false);
  const [copiedOcr, setCopiedOcr] = useState<boolean>(false);

  const loadDocument = useCallback(async (overrideDriveToken?: string) => {
    if (!cuenta?.id) return;
    setLoading(true);
    setErrorMsg('');
    setNeedsDriveAuth(false);

    try {
      const headers: Record<string, string> = {};
      let driveToken = overrideDriveToken || '';
      if (!driveToken && allowDriveConnect) {
        try {
          driveToken = (await getAccessToken(false)) || '';
        } catch {}
      }
      if (driveToken) {
        headers['x-google-access-token'] = driveToken;
      }

      const res = await fetch(`/api/cuentas-cargadas/${encodeURIComponent(cuenta.id)}/archivo`, {
        headers,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        if (res.status === 428 || errData?.needsGoogleDriveAuth) {
          setNeedsDriveAuth(true);
          setErrorMsg(
            errData?.message ||
              'Esta cuenta ya fue archivada en Google Drive. Conecta Google Drive para visualizarla.'
          );
          return;
        }
        setErrorMsg(errData?.message || `No se pudo cargar el documento (HTTP ${res.status}).`);
        return;
      }

      const resContentType = res.headers.get('content-type') || cuenta.mimeType || 'application/pdf';
      const storageHeader = (res.headers.get('x-storage-source') || '') as 's3' | 'drive' | 'local' | '';
      const blob = await res.blob();
      const nextUrl = URL.createObjectURL(blob);

      setContentType(resContentType);
      setResolvedSource(storageHeader || cuenta.storageLocation || null);
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error de red al cargar el documento.');
    } finally {
      setLoading(false);
    }
  }, [cuenta, allowDriveConnect]);

  useEffect(() => {
    if (isOpen && cuenta?.id) {
      setShowOcrPanel(false);
      setCopiedOcr(false);
      loadDocument();
    } else {
      setBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setErrorMsg('');
      setNeedsDriveAuth(false);
    }
  }, [isOpen, cuenta?.id, loadDocument]);

  useEffect(() => {
    return () => {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
    };
  }, [blobUrl]);

  const handleConnectDriveAndReload = async () => {
    setConnectingDrive(true);
    setErrorMsg('');
    try {
      const auth = await googleSignIn();
      if (auth?.accessToken) {
        await loadDocument(auth.accessToken);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'No se pudo conectar Google Drive.');
    } finally {
      setConnectingDrive(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!blobUrl || !cuenta) return;
    const isPdf = contentType.includes('pdf');
    const defaultName =
      cuenta.fileName ||
      `Cuenta_Firmada_${(cuenta.municipio || cuenta.expendio || 'EXPENDIO').replace(/\s+/g, '_')}_${(cuenta.periodo || 'MES').replace(/\s+/g, '_')}.${isPdf ? 'pdf' : 'jpg'}`;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = defaultName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCopyOcr = async () => {
    if (!cuenta?.textoOcr) return;
    try {
      await navigator.clipboard.writeText(cuenta.textoOcr);
      setCopiedOcr(true);
      setTimeout(() => setCopiedOcr(false), 2000);
    } catch {}
  };

  if (!isOpen || !cuenta) return null;

  const isPdf = contentType.includes('pdf');
  const activeSource = resolvedSource || cuenta.storageLocation || (cuenta.driveFileId && !cuenta.s3Key ? 'drive' : cuenta.s3Key ? 's3' : 'local');
  const sizeKb = cuenta.fileSizeBytes ? `${Math.max(1, Math.round(cuenta.fileSizeBytes / 1024))} KB` : null;
  const modalTitle =
    title || `Cuenta Firmada • ${cuenta.municipio || cuenta.expendio} (${cuenta.periodo})`;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 bg-slate-950/90 backdrop-blur-md">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden text-slate-100">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-800 bg-slate-950/80 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm sm:text-base text-slate-100 truncate">{modalTitle}</h3>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400">
                <span className="font-medium text-slate-300">{cuenta.encargado}</span>
                <span>•</span>
                <span className="font-mono">C.C. {cuenta.cedula}</span>
                {sizeKb && (
                  <>
                    <span>•</span>
                    <span className="text-emerald-400 font-semibold">PDF OCR ({sizeKb})</span>
                  </>
                )}
                <span>•</span>
                <span className="inline-flex items-center gap-1 font-semibold text-sky-300">
                  {activeSource === 'drive' ? (
                    <>
                      <Cloud className="w-3.5 h-3.5 text-sky-400" />
                      <span>
                        Archivado en Google Drive
                        {cuenta.driveFolderPath ? ` (${cuenta.driveFolderPath})` : ''}
                      </span>
                    </>
                  ) : activeSource === 's3' ? (
                    <>
                      <HardDrive className="w-3.5 h-3.5 text-amber-400" />
                      <span className="text-amber-300">Almacenado en AWS S3</span>
                    </>
                  ) : (
                    <>
                      <HardDrive className="w-3.5 h-3.5 text-slate-400" />
                      <span className="text-slate-300">Servidor</span>
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {cuenta.textoOcr && (
              <button
                type="button"
                onClick={() => setShowOcrPanel((v) => !v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors cursor-pointer flex items-center space-x-1.5 ${
                  showOcrPanel
                    ? 'bg-amber-500 text-slate-950 border-amber-400'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>{showOcrPanel ? 'Ocultar Texto OCR' : 'Texto OCR'}</span>
              </button>
            )}

            {blobUrl && (
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer flex items-center space-x-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar PDF</span>
              </button>
            )}

            {cuenta.driveUrl && (
              <a
                href={cuenta.driveUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 border border-sky-500/40 transition-colors flex items-center space-x-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Abrir en Drive</span>
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="Cerrar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0 bg-slate-950">
          {/* Document viewer */}
          <div className="flex-1 relative flex items-center justify-center min-h-0 overflow-hidden">
            {loading && (
              <div className="flex flex-col items-center justify-center space-y-3 text-slate-300 p-6">
                <Loader2 className="w-8 h-8 animate-spin text-emerald-400" />
                <p className="text-xs font-semibold">
                  {activeSource === 'drive'
                    ? 'Trayendo vista previa del PDF desde Google Drive...'
                    : 'Cargando PDF ultracomprimido con OCR...'}
                </p>
              </div>
            )}

            {!loading && errorMsg && (
              <div className="max-w-md mx-auto p-6 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-bold text-sm text-slate-100">
                    {needsDriveAuth ? 'Conexión con Google Drive requerida' : 'No se pudo mostrar el archivo'}
                  </h4>
                  <p className="text-xs text-slate-400 leading-relaxed">{errorMsg}</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {needsDriveAuth && allowDriveConnect && (
                    <button
                      type="button"
                      onClick={handleConnectDriveAndReload}
                      disabled={connectingDrive}
                      className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center space-x-2 cursor-pointer disabled:opacity-60"
                    >
                      {connectingDrive ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Cloud className="w-3.5 h-3.5" />
                      )}
                      <span>{connectingDrive ? 'Conectando...' : 'Conectar Google Drive'}</span>
                    </button>
                  )}

                  {cuenta.driveUrl && (
                    <a
                      href={cuenta.driveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center space-x-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Ver en Google Drive</span>
                    </a>
                  )}

                  <button
                    type="button"
                    onClick={() => loadDocument()}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center space-x-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reintentar</span>
                  </button>
                </div>
              </div>
            )}

            {!loading && !errorMsg && blobUrl && (
              isPdf ? (
                <iframe
                  src={blobUrl}
                  title={modalTitle}
                  className="w-full h-full border-0 bg-slate-900"
                />
              ) : (
                <div className="w-full h-full overflow-auto flex items-center justify-center p-4">
                  <img
                    src={blobUrl}
                    alt={modalTitle}
                    className="max-w-full max-h-full object-contain rounded-lg border border-slate-800 shadow-2xl"
                  />
                </div>
              )
            )}
          </div>

          {/* Optional OCR Extracted Text Side Panel */}
          {showOcrPanel && cuenta.textoOcr && (
            <div className="w-full lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-900/95 flex flex-col max-h-64 lg:max-h-none shrink-0">
              <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <div>
                    <h4 className="text-xs font-bold text-slate-100">Capa de Texto OCR</h4>
                    <p className="text-[10px] text-slate-400">
                      Motor: {cuenta.ocrEngine === 'tesseract' ? 'Tesseract OCR' : cuenta.ocrEngine === 'gemini' ? 'Gemini Vision OCR' : 'Metadatos OCR'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyOcr}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 flex items-center space-x-1 cursor-pointer"
                >
                  {copiedOcr ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedOcr ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>
              <div className="p-4 overflow-y-auto flex-1">
                <pre className="text-[11px] leading-relaxed text-slate-300 font-mono whitespace-pre-wrap break-words">
                  {cuenta.textoOcr}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

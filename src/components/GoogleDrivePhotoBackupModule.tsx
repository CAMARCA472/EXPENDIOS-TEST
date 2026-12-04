import React, { useState, useEffect, useCallback } from 'react';
import {
  Cloud,
  RefreshCw,
  Upload,
  Download,
  FolderOpen,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  KeyRound,
  Settings,
  Copy,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { ExpendioData } from '../types';
import {
  syncAllPhotosToGoogleDrive,
  restorePhotosFromGoogleDrive,
} from '../lib/googleDriveService';
import { getAccessToken, connectGoogleOAuth2Offline } from '../lib/googleAuth';

interface GoogleDrivePhotoBackupModuleProps {
  expendios: ExpendioData[];
  onUpdateExpendio?: (updated: ExpendioData) => void;
  onRefreshExpendios?: () => void;
}

interface DriveRegistryEntry {
  cedula: string;
  slotKey: string;
  driveFileId: string;
  webViewLink?: string;
  webContentLink?: string;
  fileName?: string;
  folderName?: string;
  municipio?: string;
  savedAt?: string;
}

export const GoogleDrivePhotoBackupModule: React.FC<GoogleDrivePhotoBackupModuleProps> = ({
  onRefreshExpendios,
}) => {
  const [isSyncingToDrive, setIsSyncingToDrive] = useState(false);
  const [isReloadingFromDrive, setIsReloadingFromDrive] = useState(false);
  const [isConnectingOAuth, setIsConnectingOAuth] = useState(false);
  const [progressText, setProgressText] = useState<string>('');
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'warning' | 'error' | 'info';
    message: string;
  } | null>(null);

  const [backedUpCount, setBackedUpCount] = useState<number>(0);
  const [hasClientToken, setHasClientToken] = useState<boolean>(false);
  const [hasRefreshToken, setHasRefreshToken] = useState<boolean>(false);
  const [hasClientSecret, setHasClientSecret] = useState<boolean>(false);
  const [connectedEmail, setConnectedEmail] = useState<string | null>(null);
  const [activeClientId, setActiveClientId] = useState<string>('');
  const [showOAuthSetup, setShowOAuthSetup] = useState<boolean>(false);
  const [customClientId, setCustomClientId] = useState<string>('');
  const [customClientSecret, setCustomClientSecret] = useState<string>('');
  const [savingCredentials, setSavingCredentials] = useState<boolean>(false);
  const [copiedOrigin, setCopiedOrigin] = useState<boolean>(false);
  const [driveRootFolderUrl, setDriveRootFolderUrl] = useState<string>(
    'https://drive.google.com/drive/u/0/search?q=Fotos%20Expendios%204-72%20-%20CAMARCA%20SAS'
  );

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';

  const fetchDriveStatus = useCallback(async () => {
    try {
      const [regRes, statusRes, locRes] = await Promise.all([
        fetch(`/api/photos/google-drive-registry?_t=${Date.now()}`, { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => null),
        fetch(`/api/admin/google-drive/status?_t=${Date.now()}`, { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => null),
        fetch(`/api/photos/storage-locations?_t=${Date.now()}`, { cache: 'no-store' })
          .then((r) => r.json())
          .catch(() => null),
      ]);

      if (regRes?.success && regRes.registry) {
        const entries = Object.values(regRes.registry) as DriveRegistryEntry[];
        const uniqueKeys = new Set<string>();
        for (const entry of entries) {
          if (!entry || !entry.driveFileId) continue;
          uniqueKeys.add(`${entry.folderName || entry.municipio || entry.cedula}_${entry.slotKey}`);
        }
        setBackedUpCount(uniqueKeys.size);
      }

      if (statusRes?.success) {
        const connected = Boolean(statusRes.connected || statusRes.hasToken || statusRes.hasRefreshToken);
        setHasClientToken(connected);
        setHasRefreshToken(Boolean(statusRes.hasRefreshToken));
        setHasClientSecret(Boolean(statusRes.hasClientSecret));
        setConnectedEmail(statusRes.email || null);
        if (statusRes.activeClientId) {
          setActiveClientId(statusRes.activeClientId);
          setCustomClientId((prev) => prev || statusRes.activeClientId);
        }
      } else {
        const token = await getAccessToken();
        setHasClientToken(Boolean(token));
      }

      if (locRes?.globalLinks?.googleDriveFolderUrl) {
        setDriveRootFolderUrl(locRes.globalLinks.googleDriveFolderUrl);
      }
    } catch {
      // Ignore transient errors
    }
  }, []);

  useEffect(() => {
    fetchDriveStatus();
  }, [fetchDriveStatus]);

  const handleCopyOrigin = async () => {
    if (!currentOrigin) return;
    try {
      await navigator.clipboard.writeText(currentOrigin);
      setCopiedOrigin(true);
      setTimeout(() => setCopiedOrigin(false), 2000);
    } catch {}
  };

  const handleSaveOAuthCredentials = async () => {
    setSavingCredentials(true);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/admin/config/oauth-credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          googleOAuthClientId: customClientId.trim(),
          googleOAuthClientSecret: customClientSecret.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCustomClientSecret('');
        setHasClientSecret(Boolean(data.hasClientSecret));
        if (data.activeClientId) setActiveClientId(data.activeClientId);
        setStatusBanner({
          type: 'success',
          message:
            'Credenciales OAuth guardadas en el servidor. Ahora haz clic en "Conectar Cuenta" para generar la sesión permanente 24/7.',
        });
        await fetchDriveStatus();
      } else {
        throw new Error(data.message || 'No se pudieron guardar las credenciales');
      }
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        message: `Error guardando credenciales OAuth: ${err?.message || 'Error inesperado'}`,
      });
    } finally {
      setSavingCredentials(false);
    }
  };

  const handleConnectGoogleDrive = async () => {
    setIsConnectingOAuth(true);
    setStatusBanner(null);
    try {
      const res = await connectGoogleOAuth2Offline();
      if (res.success && res.accessToken) {
        setHasClientToken(true);
        setHasRefreshToken(Boolean(res.hasRefreshToken));
        if (res.email) setConnectedEmail(res.email);
        setStatusBanner(
          res.hasRefreshToken
            ? {
                type: 'success',
                message:
                  'Cuenta de Google Drive vinculada de forma permanente (renovación automática 24/7 guardada en la nube).',
              }
            : {
                type: 'warning',
                message:
                  'Cuenta conectada en modo temporal (expira en 1 hora). Para que NO se desconecte al día siguiente, ingresa la Clave Secreta (Client Secret) en "Configurar OAuth" y vuelve a conectar.',
              }
        );
        if (!res.hasRefreshToken) {
          setShowOAuthSetup(true);
        }
        await fetchDriveStatus();
      } else {
        const errMsg = res.error || 'No se completó la autorización de Google Drive.';
        setStatusBanner({
          type: 'error',
          message: errMsg,
        });
        setShowOAuthSetup(true);
      }
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        message: err?.message || 'No se pudo completar la autorización con Google Drive.',
      });
      setShowOAuthSetup(true);
    } finally {
      setIsConnectingOAuth(false);
    }
  };

  const handleSyncPhotosToGoogleDrive = async () => {
    if (isSyncingToDrive || isReloadingFromDrive) return;
    setIsSyncingToDrive(true);
    setStatusBanner(null);
    setProgressPercent(10);
    setProgressText('Preparando respaldo hacia Google Drive...');

    try {
      let syncedCount = 0;

      setProgressPercent(25);
      setProgressText('Sincronizando fotografías desde el servidor hacia Google Drive...');
      const serverSyncRes = await fetch('/api/admin/google-drive/sync-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
        .then((r) => r.json())
        .catch(() => null);

      if (serverSyncRes?.success) {
        syncedCount += Number(serverSyncRes.uploaded || 0) + Number(serverSyncRes.skipped || 0);
      }

      let token = await getAccessToken();
      if (!token && !serverSyncRes?.success) {
        setProgressText('Solicitando autorización de Google Drive...');
        const authRes = await connectGoogleOAuth2Offline();
        if (authRes.success && authRes.accessToken) {
          token = authRes.accessToken;
          setHasClientToken(true);
          setHasRefreshToken(Boolean(authRes.hasRefreshToken));
        } else {
          setShowOAuthSetup(true);
          throw new Error(
            authRes.error ||
              'No hay sesión activa de Google Drive. Registra el origen en Google Cloud Console y conecta tu cuenta.'
          );
        }
      }

      if (token) {
        setProgressPercent(50);
        const clientResult = await syncAllPhotosToGoogleDrive(
          token,
          (current, total, photoName) => {
            setProgressText(`Subiendo (${current}/${total}): ${photoName}`);
            if (total > 0) {
              setProgressPercent(Math.min(95, 40 + Math.round((current / total) * 55)));
            }
          }
        );
        syncedCount = Math.max(syncedCount, clientResult.totalUploaded);
      }

      setProgressPercent(95);
      setProgressText('Verificando registro de respaldo...');
      const recRes = await fetch('/api/admin/google-drive/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      })
        .then((r) => r.json())
        .catch(() => null);

      await fetchDriveStatus();
      if (onRefreshExpendios) onRefreshExpendios();

      setProgressPercent(100);
      const totalBackedUp = recRes?.reconciledCount || backedUpCount || syncedCount;
      setStatusBanner({
        type: 'success',
        message: `Sincronización completada: ${totalBackedUp} fotografías respaldadas en Google Drive.`,
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        message: `Error al sincronizar con Google Drive: ${err?.message || 'Error inesperado'}`,
      });
    } finally {
      setIsSyncingToDrive(false);
      setTimeout(() => {
        setProgressText('');
        setProgressPercent(0);
      }, 2500);
    }
  };

  const handleReloadPhotosFromGoogleDrive = async () => {
    if (isReloadingFromDrive || isSyncingToDrive) return;
    setIsReloadingFromDrive(true);
    setStatusBanner(null);
    setProgressPercent(15);
    setProgressText('Consultando respaldo de Google Drive...');

    try {
      let restoredTotal = 0;

      const token = await getAccessToken();
      if (token) {
        setProgressPercent(35);
        const restoreRes = await restorePhotosFromGoogleDrive(
          token,
          (current, total, fileName) => {
            setProgressText(`Restaurando (${current}/${total}): ${fileName}`);
            if (total > 0) {
              setProgressPercent(Math.min(75, 25 + Math.round((current / total) * 50)));
            }
          }
        );
        restoredTotal += restoreRes.restoredCount;
      }

      setProgressPercent(85);
      setProgressText('Vinculando fotografías en el sistema...');
      const [reconcileRes, scanRes] = await Promise.all([
        fetch('/api/admin/google-drive/reconcile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        })
          .then((r) => r.json())
          .catch(() => null),
        fetch('/api/admin/photos/scan-and-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        })
          .then((r) => r.json())
          .catch(() => null),
      ]);

      if (typeof window !== 'undefined' && 'caches' in window) {
        try {
          await window.caches.delete('camarca-verified-photos-v2');
        } catch {}
      }

      await fetchDriveStatus();
      if (onRefreshExpendios) onRefreshExpendios();

      setProgressPercent(100);
      const totalLinked =
        restoredTotal ||
        reconcileRes?.reconciledCount ||
        scanRes?.linkedPhotosCount ||
        backedUpCount;

      setStatusBanner({
        type: 'success',
        message: `Fotografías cargadas exitosamente desde Google Drive (${totalLinked} imágenes vinculadas).`,
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'error',
        message: `Error al cargar fotos desde Google Drive: ${err?.message || 'Error de conexión'}`,
      });
    } finally {
      setIsReloadingFromDrive(false);
      setTimeout(() => {
        setProgressText('');
        setProgressPercent(0);
      }, 2500);
    }
  };

  const connectionLabel = hasRefreshToken
    ? 'Permanente 24/7'
    : hasClientToken
    ? 'Sesión Temporal (1h)'
    : 'Sin conectar';

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Left: Clean title & unboxed metadata */}
        <div className="flex items-start space-x-3.5 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-sky-400 shrink-0 mt-0.5">
            <Cloud className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm sm:text-base font-semibold text-slate-100 tracking-tight">
              Respaldo Fotográfico en Google Drive
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 tabular-nums">
              <span
                className={
                  hasRefreshToken
                    ? 'text-emerald-400 font-semibold'
                    : hasClientToken
                    ? 'text-amber-400 font-semibold'
                    : 'text-rose-400 font-semibold'
                }
              >
                {connectionLabel}
              </span>
              {connectedEmail && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-300">{connectedEmail}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className={backedUpCount > 0 ? 'text-emerald-400 font-medium' : 'text-slate-400 font-medium'}>
                {backedUpCount} fotografías respaldadas
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500 font-mono text-[11px]">
                &#123;Municipio&#125;_&#123;TipoFoto&#125;_&#123;DDMMAAAA&#125;.jpg
              </span>
            </div>
          </div>
        </div>

        {/* Right: Primary & secondary controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSyncPhotosToGoogleDrive}
            disabled={isSyncingToDrive || isReloadingFromDrive}
            className="bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold py-2 px-4 rounded-lg text-xs flex items-center space-x-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            title="Sincronizar fotografías hacia Google Drive"
          >
            <Upload className={`w-3.5 h-3.5 shrink-0 ${isSyncingToDrive ? 'animate-bounce' : ''}`} />
            <span>
              {isSyncingToDrive ? 'Sincronizando...' : 'Sincronizar a Google Drive'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleReloadPhotosFromGoogleDrive}
            disabled={isReloadingFromDrive || isSyncingToDrive}
            className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 border border-slate-700 font-semibold py-2 px-4 rounded-lg text-xs flex items-center space-x-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            title="Cargar y restaurar fotografías desde Google Drive en caso necesario"
          >
            <Download className={`w-3.5 h-3.5 text-emerald-400 shrink-0 ${isReloadingFromDrive ? 'animate-bounce' : ''}`} />
            <span>
              {isReloadingFromDrive ? 'Cargando fotos...' : 'Cargar desde Google Drive'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleConnectGoogleDrive}
            disabled={isConnectingOAuth || isSyncingToDrive || isReloadingFromDrive}
            className="bg-slate-950 hover:bg-slate-800 text-slate-200 border border-slate-700 font-medium py-2 px-3 rounded-lg text-xs flex items-center space-x-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            title="Conectar o renovar autorización de Google Drive"
          >
            <KeyRound
              className={`w-3.5 h-3.5 shrink-0 ${
                hasRefreshToken ? 'text-emerald-400' : 'text-amber-400'
              }`}
            />
            <span>
              {isConnectingOAuth
                ? 'Conectando...'
                : hasRefreshToken
                ? 'Reconectar Permanente'
                : hasClientToken
                ? 'Activar Permanente'
                : 'Conectar Cuenta'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowOAuthSetup((prev) => !prev)}
            className={`border font-medium py-2 px-3 rounded-lg text-xs flex items-center space-x-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              showOAuthSetup
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-slate-950 hover:bg-slate-800 text-slate-300 border-slate-800'
            }`}
            title="Configurar credenciales OAuth y solucionar Error 400: origin_mismatch"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span>Configurar OAuth</span>
          </button>

          <a
            href={driveRootFolderUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 font-medium py-2 px-3 rounded-lg text-xs flex items-center space-x-1.5 transition-colors whitespace-nowrap shrink-0"
            title="Abrir carpeta principal en Google Drive"
          >
            <FolderOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Abrir Drive</span>
            <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
          </a>
        </div>
      </div>

      {/* Collapsible OAuth2 Permanent Setup & origin_mismatch Diagnostic Panel */}
      {showOAuthSetup && (
        <div className="bg-slate-950 border border-slate-800 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
            <div className="flex items-center space-x-2 text-slate-100 font-semibold">
              <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Conexión Permanente 24/7 y Solución a Error 400 (origin_mismatch)</span>
            </div>
            <span
              className={`text-[11px] font-semibold ${
                hasClientSecret ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {hasClientSecret
                ? '✓ Clave Secreta (Client Secret) activa en servidor'
                : 'Falta Clave Secreta (Client Secret) para renovación 24/7'}
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Origin diagnostic */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-slate-300">
                1. Registra este origen exacto en Google Cloud Console
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                En <strong>Google Cloud Console → APIs y servicios → Credenciales</strong>, abre tu ID de cliente OAuth
                2.0 y agrégalo en <strong>Orígenes autorizados de JavaScript</strong>:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-sky-300 font-mono truncate">
                  {currentOrigin || 'https://expendios-camarca.onrender.com'}
                </code>
                <button
                  type="button"
                  onClick={handleCopyOrigin}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center space-x-1 cursor-pointer shrink-0"
                >
                  {copiedOrigin ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] text-amber-300/90 leading-relaxed">
                Para evitar que Google desconecte la cuenta a los 7 días, en{' '}
                <strong>Pantalla de consentimiento OAuth → Público</strong> cambia el estado de publicación a{' '}
                <strong>En producción</strong>.
              </p>
            </div>

            {/* Client ID & Secret form */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-slate-300">
                2. Credenciales OAuth 2.0 (para no desconectarse al día siguiente)
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">ID de Cliente (Client ID)</label>
                <input
                  type="text"
                  value={customClientId}
                  onChange={(e) => setCustomClientId(e.target.value)}
                  placeholder={activeClientId || 'xxxx.apps.googleusercontent.com'}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Clave Secreta (Client Secret)
                </label>
                <input
                  type="password"
                  value={customClientSecret}
                  onChange={(e) => setCustomClientSecret(e.target.value)}
                  placeholder={
                    hasClientSecret
                      ? '•••••••••• (Guardada en servidor — déjalo vacío para conservarla)'
                      : 'Pega aquí el Client Secret de Google Cloud Console...'
                  }
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSaveOAuthCredentials}
                  disabled={savingCredentials}
                  className="bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold py-1.5 px-3.5 rounded-lg text-xs flex items-center space-x-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{savingCredentials ? 'Guardando...' : 'Guardar Credenciales'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Progress Bar */}
      {(isSyncingToDrive || isReloadingFromDrive || progressPercent > 0) && (
        <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-300 tabular-nums">
            <div className="flex items-center space-x-2 min-w-0">
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
              <span className="truncate">{progressText || 'Procesando operación en Google Drive...'}</span>
            </div>
            <span className="font-mono text-sky-400 shrink-0 ml-2">{progressPercent}%</span>
          </div>
          <div className="w-full bg-slate-900 h-1.5 rounded-full overflow-hidden">
            <div
              className="bg-sky-500 h-full transition-all duration-200 rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* Status Notification */}
      {statusBanner && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            statusBanner.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-200'
              : statusBanner.type === 'warning'
              ? 'bg-amber-950/40 border-amber-800/60 text-amber-200'
              : statusBanner.type === 'error'
              ? 'bg-rose-950/40 border-rose-800/60 text-rose-200'
              : 'bg-sky-950/40 border-sky-800/60 text-sky-200'
          }`}
        >
          <div className="flex items-center space-x-2 min-w-0">
            {statusBanner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span className="break-words">{statusBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-slate-400 hover:text-slate-200 text-[11px] underline shrink-0 cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      )}
    </div>
  );
};

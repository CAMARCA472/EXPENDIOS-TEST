import {
  saveEncryptedRefreshToken,
  getStoredRefreshToken,
  clearEncryptedRefreshToken,
  hasStoredRefreshToken,
  saveTokenExpiration,
  getTokenExpiration,
  isAccessTokenExpired,
  getTimeUntilExpiration
} from './cryptoToken';

export {
  hasStoredRefreshToken,
  getTokenExpiration,
  isAccessTokenExpired,
  getTimeUntilExpiration
};

export interface GoogleUser {
  email?: string | null;
  displayName?: string | null;
  photoURL?: string | null;
  uid?: string;
}

export type User = GoogleUser;

// Scopes for Google Drive photo backup
export const SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
];

const GOOGLE_CLIENT_ID = '1094702324887-rp4lbvga43esdfrgjvp00huuf2tihoit.apps.googleusercontent.com';

async function resolveClientId(): Promise<string> {
  try {
    const res = await fetch('/api/admin/google-drive/token');
    if (res.ok) {
      const data = await res.json();
      if (data.googleOAuthClientId && data.googleOAuthClientId.trim()) {
        return data.googleOAuthClientId.trim();
      }
    }
  } catch {}
  return GOOGLE_CLIENT_ID;
}

// In-memory token cache with active session support
let cachedAccessToken: string | null = null;
let cachedUser: GoogleUser | null = null;
let serverHasRefreshToken = false;
let isSigningIn = false;
let activeRefreshPromise: Promise<string | null> | null = null;

export const hasServerRefreshToken = (): boolean => serverHasRefreshToken;

const SESSION_TOKEN_KEY = 'camarca_gdrive_access_token';
const SESSION_TIMESTAMP_KEY = 'camarca_gdrive_token_ts';
const SESSION_EMAIL_KEY = 'camarca_gdrive_email';
const SESSION_NAME_KEY = 'camarca_gdrive_name';

function formatGisPopupError(err: any): string {
  const raw = String(err?.message || err?.type || err || '').toLowerCase();
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (raw.includes('popup_closed') || raw.includes('closed')) {
    return `La ventana de Google se cerró antes de completar la autorización. Si apareció "Error 400: origin_mismatch", registra "${origin}" en Google Cloud Console → Orígenes autorizados de JavaScript.`;
  }
  if (raw.includes('popup_failed_to_open')) {
    return 'El navegador bloqueó la ventana emergente de Google. Permite las ventanas emergentes para este sitio e intenta de nuevo.';
  }
  if (raw.includes('origin_mismatch') || raw.includes('redirect_uri_mismatch')) {
    return `Error 400 (origin_mismatch): Registra el origen "${origin}" en Google Cloud Console → Credenciales → ID de cliente OAuth 2.0 → Orígenes autorizados de JavaScript.`;
  }
  return err?.message || err?.type || 'No se pudo completar la autorización con Google.';
}

function getStoredSessionToken(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const token = window.localStorage.getItem(SESSION_TOKEN_KEY) || window.sessionStorage.getItem(SESSION_TOKEN_KEY);
    if (token && token.trim().length > 10) {
      return token.trim();
    }
  } catch {}
  return null;
}

function saveSessionToken(
  token: string | null,
  email?: string,
  displayName?: string,
  expiresInSeconds: number = 3600,
  syncToServer: boolean = true
) {
  try {
    if (typeof window === 'undefined') return;
    if (token && token.trim().length > 10) {
      const cleanToken = token.trim();
      window.localStorage.setItem(SESSION_TOKEN_KEY, cleanToken);
      window.localStorage.setItem(SESSION_TIMESTAMP_KEY, Date.now().toString());
      window.sessionStorage.setItem(SESSION_TOKEN_KEY, cleanToken);
      window.sessionStorage.setItem(SESSION_TIMESTAMP_KEY, Date.now().toString());
      saveTokenExpiration(expiresInSeconds);

      if (email) {
        window.localStorage.setItem(SESSION_EMAIL_KEY, email);
        window.sessionStorage.setItem(SESSION_EMAIL_KEY, email);
      }
      if (displayName) {
        window.localStorage.setItem(SESSION_NAME_KEY, displayName);
        window.sessionStorage.setItem(SESSION_NAME_KEY, displayName);
      }

      if (syncToServer) {
        // Persistir al servidor backend (el Refresh Token se gestiona exclusivamente en el servidor y bóveda cloud S3)
        fetch('/api/admin/google-drive/set-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accessToken: cleanToken,
            expiresIn: expiresInSeconds,
            email: email || (typeof window !== 'undefined' ? window.localStorage.getItem(SESSION_EMAIL_KEY) || '' : ''),
            displayName: displayName || (typeof window !== 'undefined' ? window.localStorage.getItem(SESSION_NAME_KEY) || '' : ''),
          }),
        }).catch(() => {});
      }
    } else {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
      window.localStorage.removeItem(SESSION_TIMESTAMP_KEY);
      window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
      window.sessionStorage.removeItem(SESSION_TIMESTAMP_KEY);
    }
  } catch {}
}

/**
 * Renueva automáticamente el Access Token utilizando el Refresh Token
 * persistido de forma segura en el servidor y la bóveda cloud (S3).
 */
export const refreshGoogleAccessToken = async (): Promise<string | null> => {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  activeRefreshPromise = (async () => {
    try {
      const res = await fetch('/api/admin/google-drive/refresh-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      const data = await res.json();
      if (res.ok && data.success && data.accessToken) {
        const newAccessToken = data.accessToken;
        const expiresIn = Number(data.expiresIn) || 3600;

        cachedAccessToken = newAccessToken;
        serverHasRefreshToken = true;
        saveTokenExpiration(expiresIn);
        // El servidor ya persistió el token renovado; no necesitamos re-invocar /set-token
        saveSessionToken(newAccessToken, undefined, undefined, expiresIn, false);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('googleDriveTokenRefreshed', {
              detail: { accessToken: newAccessToken, expiresIn, hasRefreshToken: true },
            })
          );
        }

        console.log(`[GoogleAuth] ✓ Token de acceso renovado automáticamente desde el servidor. Vigencia: ${expiresIn}s`);
        return newAccessToken;
      } else {
        console.warn('[GoogleAuth] Renovación automática no disponible:', data.error);
        return null;
      }
    } catch (err: any) {
      console.error('[GoogleAuth] Error durante la renovación de token:', err.message);
      return null;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
};

// Temporizador proactivo para renovar token antes de que expire (< 5 min)
if (typeof window !== 'undefined') {
  setInterval(async () => {
    try {
      if ((serverHasRefreshToken || hasStoredRefreshToken()) && isAccessTokenExpired(300)) {
        await refreshGoogleAccessToken();
      }
    } catch {}
  }, 60 * 1000);
}

export const initAuth = (
  onAuthSuccess?: (user: GoogleUser, token: string) => void,
  onAuthFailure?: () => void
) => {
  const storedToken = getStoredSessionToken();
  const email = typeof window !== 'undefined' ? window.localStorage.getItem(SESSION_EMAIL_KEY) || 'admin@camarca.com' : 'admin@camarca.com';
  const displayName = typeof window !== 'undefined' ? window.localStorage.getItem(SESSION_NAME_KEY) || 'Administrador' : 'Administrador';

  const defaultUser: GoogleUser = { email, displayName };

  // Intentar recuperar o renovar token desde el servidor (que auto-renueva con el Refresh Token en S3)
  const tryRecoverToken = async () => {
    // 1. Consultar estado y token activo del servidor (el servidor renueva automáticamente si hay Refresh Token)
    try {
      const res = await fetch('/api/admin/google-drive/token', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        serverHasRefreshToken = Boolean(data.hasRefreshToken);
        if (data.success && data.accessToken && data.hasToken) {
          cachedAccessToken = data.accessToken;
          const u: GoogleUser = {
            email: data.email || email,
            displayName: data.displayName || displayName,
          };
          cachedUser = u;
          const remainingSec = data.expiresAt
            ? Math.max(60, Math.floor((Number(data.expiresAt) - Date.now()) / 1000))
            : 3600;
          saveSessionToken(data.accessToken, u.email || '', u.displayName || '', remainingSec, false);
          if (onAuthSuccess) onAuthSuccess(u, data.accessToken);
          return;
        }
      }
    } catch {}

    // 2. Probar renovación explícita con Refresh Token en el servidor
    try {
      const refreshedToken = await refreshGoogleAccessToken();
      if (refreshedToken) {
        cachedAccessToken = refreshedToken;
        cachedUser = defaultUser;
        if (onAuthSuccess) onAuthSuccess(defaultUser, refreshedToken);
        return;
      }
    } catch {}

    // 3. Si aún tenemos token local vigente, preservarlo
    if (storedToken && !isAccessTokenExpired(0)) {
      cachedAccessToken = storedToken;
      cachedUser = defaultUser;
      if (onAuthSuccess) onAuthSuccess(defaultUser, storedToken);
      return;
    }

    if (onAuthFailure) onAuthFailure();
  };

  if (storedToken && !isAccessTokenExpired(60)) {
    cachedAccessToken = storedToken;
    cachedUser = defaultUser;
    if (onAuthSuccess) onAuthSuccess(defaultUser, storedToken);
    // Sincronizar bandera serverHasRefreshToken en segundo plano
    fetch('/api/admin/google-drive/token', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.success) {
          serverHasRefreshToken = Boolean(data.hasRefreshToken);
        }
      })
      .catch(() => {});
  } else {
    tryRecoverToken();
  }

  return () => {};
};


/**
 * Inicio de sesión con Google usando Google Identity Services (GIS)
 * Prefiere el flujo de código offline para obtener y persistir el Refresh Token permanente en el servidor.
 */
export const googleSignIn = async (): Promise<{
  user: GoogleUser;
  accessToken: string;
  hasRefreshToken?: boolean;
} | null> => {
  const offlineRes = await connectGoogleOAuth2Offline();
  if (offlineRes.success && offlineRes.accessToken) {
    let userInfo: GoogleUser = {
      email: offlineRes.email || cachedUser?.email || 'admin@camarca.com',
      displayName: offlineRes.displayName || cachedUser?.displayName || 'Administrador CAMARCA',
    };
    if (!offlineRes.email) {
      try {
        const uRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${offlineRes.accessToken}` },
        });
        if (uRes.ok) {
          const uJson = await uRes.json();
          userInfo = {
            email: uJson.email,
            displayName: uJson.name,
            photoURL: uJson.picture,
            uid: uJson.sub,
          };
        }
      } catch {}
    }

    cachedUser = userInfo;
    cachedAccessToken = offlineRes.accessToken;
    return {
      user: userInfo,
      accessToken: offlineRes.accessToken,
      hasRefreshToken: offlineRes.hasRefreshToken,
    };
  }

  throw new Error(offlineRes.error || 'No se pudo completar la vinculación con Google Drive.');
};

/**
 * Flujo de autorización OAuth2 Offline con Google Identity Services (GIS)
 * Permite obtener el Refresh Token permanente mediante intercambio de código en el servidor.
 */
export const connectGoogleOAuth2Offline = async (): Promise<{
  success: boolean;
  accessToken?: string;
  hasRefreshToken: boolean;
  email?: string | null;
  displayName?: string | null;
  connectionMode?: 'permanent_offline' | 'temporary_1h';
  error?: string;
}> => {
  if (isSigningIn) {
    return {
      success: false,
      hasRefreshToken: serverHasRefreshToken,
      error: 'Ya hay una ventana de autorización de Google abierta.',
    };
  }

  isSigningIn = true;

  return new Promise((resolve) => {
    let settled = false;
    const finish = (payload: {
      success: boolean;
      accessToken?: string;
      hasRefreshToken: boolean;
      email?: string | null;
      displayName?: string | null;
      connectionMode?: 'permanent_offline' | 'temporary_1h';
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      isSigningIn = false;
      resolve(payload);
    };

    try {
      const googleObj = typeof window !== 'undefined' ? (window as any).google : null;
      if (!googleObj?.accounts?.oauth2) {
        fetch('/api/admin/google-drive/token', { cache: 'no-store' })
          .then((res) => res.json())
          .then((data) => {
            if (data.success && data.accessToken && data.hasToken) {
              serverHasRefreshToken = Boolean(data.hasRefreshToken);
              cachedAccessToken = data.accessToken;
              cachedUser = {
                email: data.email || 'admin@camarca.com',
                displayName: data.displayName || 'Administrador',
              };
              finish({
                success: true,
                accessToken: data.accessToken,
                hasRefreshToken: Boolean(data.hasRefreshToken),
                email: data.email || null,
                displayName: data.displayName || null,
                connectionMode: data.hasRefreshToken ? 'permanent_offline' : 'temporary_1h',
              });
            } else {
              finish({
                success: false,
                hasRefreshToken: false,
                error: 'Google Identity Services aún no ha cargado. Recarga la página e intenta de nuevo.',
              });
            }
          })
          .catch((err) => finish({ success: false, hasRefreshToken: false, error: err.message }));
        return;
      }

      fetch('/api/admin/google-drive/token', { cache: 'no-store' })
        .then((res) => res.json())
        .then((data) => {
          const activeClientId =
            (data?.activeClientId && String(data.activeClientId).trim()) ||
            (data?.googleOAuthClientId && String(data.googleOAuthClientId).trim()) ||
            GOOGLE_CLIENT_ID;
          const hasClientSecret = Boolean(data?.hasClientSecret);

          if (!hasClientSecret) {
            console.log('[GoogleAuth] Sin Client Secret en el servidor: usando initTokenClient (sesión temporal de 1h).');
            const client = googleObj.accounts.oauth2.initTokenClient({
              client_id: activeClientId,
              scope: SCOPES.join(' '),
              prompt: 'consent',
              error_callback: (err: any) => {
                finish({
                  success: false,
                  hasRefreshToken: false,
                  error: formatGisPopupError(err),
                });
              },
              callback: async (response: any) => {
                if (response.error) {
                  finish({
                    success: false,
                    hasRefreshToken: false,
                    error: formatGisPopupError(response.error_description || response.error),
                  });
                  return;
                }

                if (response.access_token) {
                  const token = response.access_token;
                  cachedAccessToken = token;
                  const expiresIn = Number(response.expires_in) || 3600;

                  let userInfo: GoogleUser = { email: 'admin@camarca.com', displayName: 'Administrador CAMARCA' };
                  try {
                    const uRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                      headers: { Authorization: `Bearer ${token}` },
                    });
                    if (uRes.ok) {
                      const uJson = await uRes.json();
                      userInfo = {
                        email: uJson.email,
                        displayName: uJson.name,
                        photoURL: uJson.picture,
                        uid: uJson.sub,
                      };
                    }
                  } catch {}

                  cachedUser = userInfo;
                  saveSessionToken(token, userInfo.email || '', userInfo.displayName || '', expiresIn, true);

                  finish({
                    success: true,
                    accessToken: token,
                    hasRefreshToken: false,
                    email: userInfo.email || null,
                    displayName: userInfo.displayName || null,
                    connectionMode: 'temporary_1h',
                  });
                } else {
                  finish({
                    success: false,
                    hasRefreshToken: false,
                    error: 'No se recibió token de acceso de Google.',
                  });
                }
              },
            });

            client.requestAccessToken();
            return;
          }

          // Con Client Secret configurado en el servidor, usamos flujo OAuth2 Offline para obtener Refresh Token permanente
          const client = googleObj.accounts.oauth2.initCodeClient({
            client_id: activeClientId,
            scope: SCOPES.join(' '),
            ux_mode: 'popup',
            select_account: true,
            access_type: 'offline',
            prompt: 'consent',
            error_callback: (err: any) => {
              finish({
                success: false,
                hasRefreshToken: false,
                error: formatGisPopupError(err),
              });
            },
            callback: async (response: any) => {
              if (response.error) {
                finish({
                  success: false,
                  hasRefreshToken: false,
                  error: formatGisPopupError(response.error),
                });
                return;
              }

              if (response.code) {
                try {
                  const exchangeRes = await fetch('/api/admin/google-drive/oauth2/code-exchange', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      code: response.code,
                      redirectUri: 'postmessage',
                    }),
                  });

                  const exchangeData = await exchangeRes.json();
                  if (exchangeRes.ok && exchangeData.success && exchangeData.accessToken) {
                    cachedAccessToken = exchangeData.accessToken;
                    const expiresIn = Number(exchangeData.expiresIn) || 3600;
                    const hasRefresh = Boolean(exchangeData.hasRefreshToken);
                    serverHasRefreshToken = hasRefresh;

                    const userEmail = exchangeData.email || undefined;
                    const userDisplayName = exchangeData.displayName || undefined;
                    if (userEmail || userDisplayName) {
                      cachedUser = {
                        email: userEmail || cachedUser?.email || 'admin@camarca.com',
                        displayName: userDisplayName || cachedUser?.displayName || 'Administrador CAMARCA',
                      };
                    }

                    // El Refresh Token queda protegido en el servidor y la bóveda cloud (S3), nunca en el navegador
                    clearEncryptedRefreshToken();
                    saveSessionToken(exchangeData.accessToken, userEmail, userDisplayName, expiresIn, false);

                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(
                        new CustomEvent('googleDriveTokenRefreshed', {
                          detail: {
                            accessToken: exchangeData.accessToken,
                            expiresIn,
                            hasRefreshToken: hasRefresh,
                            email: userEmail || null,
                            displayName: userDisplayName || null,
                          },
                        })
                      );
                    }

                    finish({
                      success: true,
                      accessToken: exchangeData.accessToken,
                      hasRefreshToken: hasRefresh,
                      email: userEmail || null,
                      displayName: userDisplayName || null,
                      connectionMode: hasRefresh ? 'permanent_offline' : 'temporary_1h',
                    });
                  } else {
                    finish({
                      success: false,
                      hasRefreshToken: false,
                      error: exchangeData.error || 'Fallo en el intercambio de código OAuth2',
                    });
                  }
                } catch (err: any) {
                  finish({ success: false, hasRefreshToken: false, error: err.message });
                }
              } else {
                finish({
                  success: false,
                  hasRefreshToken: false,
                  error: 'No se recibió código de autorización de Google.',
                });
              }
            },
          });

          client.requestCode();
        })
        .catch((e) => finish({ success: false, hasRefreshToken: false, error: e.message }));
    } catch (err: any) {
      finish({ success: false, hasRefreshToken: false, error: err.message });
    }
  });
};

export const saveManualRefreshToken = async (rawToken: string): Promise<boolean> => {
  if (!rawToken || rawToken.trim().length < 5) return false;
  try {
    const cleanToken = rawToken.trim();
    const res = await fetch('/api/admin/google-drive/set-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: cleanToken }),
    });
    if (res.ok) {
      const newAccessToken = await refreshGoogleAccessToken();
      if (newAccessToken) {
        serverHasRefreshToken = true;
        return true;
      }
    }
    return false;
  } catch (err) {
    console.error('Error guardando refresh token manual en el servidor:', err);
    return false;
  }
};

export const getAccessToken = async (forceRefresh: boolean = false): Promise<string | null> => {
  if (!forceRefresh && cachedAccessToken && !isAccessTokenExpired(60)) {
    return cachedAccessToken;
  }

  // 1. Consultar token activo o auto-renovado en el servidor
  try {
    const res = await fetch('/api/admin/google-drive/token', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      serverHasRefreshToken = Boolean(data.hasRefreshToken);
      if (data.success && data.accessToken && data.hasToken) {
        cachedAccessToken = data.accessToken;
        const remainingSec = data.expiresAt
          ? Math.max(60, Math.floor((Number(data.expiresAt) - Date.now()) / 1000))
          : 3600;
        saveSessionToken(data.accessToken, data.email, data.displayName, remainingSec, false);
        return data.accessToken;
      }
    }
  } catch {}

  // 2. Fallback: intentar renovación directa en el servidor si hay Refresh Token
  const refreshed = await refreshGoogleAccessToken();
  if (refreshed) {
    return refreshed;
  }

  return !isAccessTokenExpired(0) ? cachedAccessToken : null;
};

export const setCachedAccessToken = (token: string | null) => {
  cachedAccessToken = token;
  saveSessionToken(token);
};

export const getCachedUser = (): GoogleUser | null => {
  return cachedUser;
};

export const clearSessionToken = () => {
  cachedAccessToken = null;
  cachedUser = null;
  serverHasRefreshToken = false;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(SESSION_TOKEN_KEY);
      window.localStorage.removeItem(SESSION_TIMESTAMP_KEY);
      window.localStorage.removeItem(SESSION_EMAIL_KEY);
      window.localStorage.removeItem(SESSION_NAME_KEY);
      window.sessionStorage.removeItem(SESSION_TOKEN_KEY);
      window.sessionStorage.removeItem(SESSION_TIMESTAMP_KEY);
      window.sessionStorage.removeItem(SESSION_EMAIL_KEY);
      window.sessionStorage.removeItem(SESSION_NAME_KEY);
    }
  } catch {}
  clearEncryptedRefreshToken();
};

export const logoutGoogle = async () => {
  clearSessionToken();
  try {
    await fetch('/api/admin/google-drive/set-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: 'cleared', disconnect: true }),
    });
  } catch {}
};

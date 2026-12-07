import React, { useState } from 'react';
import { UserSession, Role } from '../types';
import { CAMARCA_LOGO_SRC, CAMARCA_LOGO_PUBLIC_URL } from './CamarcaLogo';
import { 
  KeyRound, 
  AlertCircle, 
  ArrowRight, 
  MessageCircle, 
  ShieldCheck, 
  Store, 
  Building2, 
  CheckCircle2, 
  ChevronRight,
  HelpCircle,
  Sparkles,
  Lock,
  Eye,
  EyeOff
} from 'lucide-react';

interface LoginModalProps {
  onLoginSuccess: (session: UserSession) => void;
  onClearNotice?: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({ onLoginSuccess, onClearNotice }) => {
  const [inputVal, setInputVal] = useState<string>('');
  const [adminPassword, setAdminPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [passwordStepRequired, setPasswordStepRequired] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [showWhatsAppHelp, setShowWhatsAppHelp] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  
  // Role selector step for Super-Admin ID 1094269932
  const [pendingAdminUser, setPendingAdminUser] = useState<UserSession | null>(null);

  const trimmed = inputVal.trim().toLowerCase();
  const normalizedDigits = inputVal.replace(/\D/g, '');
  const isTextAdmin = trimmed === 'admin' || trimmed === 'administrador';
  const isCliente472NitTyped =
    normalizedDigits === '9000629179' || normalizedDigits === '900062917';
  const isAdminCedulaTyped =
    normalizedDigits === '1094269932' ||
    normalizedDigits === '9005042417' ||
    normalizedDigits === '900504241' ||
    isTextAdmin;
  const requiresAdditionalPassword =
    isAdminCedulaTyped || isCliente472NitTyped || passwordStepRequired;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (onClearNotice) onClearNotice();
    const cleanId = isTextAdmin ? '1094269932' : inputVal.trim();
    if (!cleanId) {
      setErrorMsg('Por favor ingresa tu número de Cédula o NIT de acceso.');
      setShowWhatsAppHelp(false);
      return;
    }

    if (requiresAdditionalPassword && !adminPassword.trim()) {
      setPasswordStepRequired(true);
      setErrorMsg(
        isCliente472NitTyped
          ? 'Por seguridad, ingresa tu contraseña adicional para el acceso de Cliente 4-72.'
          : 'Por seguridad, ingresa tu contraseña adicional de Administrador.'
      );
      setShowWhatsAppHelp(false);
      return;
    }

    setLoading(true);
    setErrorMsg('');
    setShowWhatsAppHelp(false);

    try {
      // Borrar caché antes de iniciar sesión
      if (typeof window !== 'undefined' && typeof (window as any).clearAppCache === 'function') {
        try {
          await (window as any).clearAppCache();
        } catch {}
      }

      let res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          cedula: cleanId,
          passwordOrCedula: cleanId,
          adminPassword: adminPassword.trim(),
          password: adminPassword.trim(),
        }),
      });

      let data = await res.json().catch(() => null);

      // Reintento resiliente si la conexión fue interceptada por proxy o reinicio temporal
      if (!data || data.error === 'INVALID_JSON_RESPONSE') {
        await new Promise((r) => setTimeout(r, 450));
        res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            cedula: cleanId,
            passwordOrCedula: cleanId,
            adminPassword: adminPassword.trim(),
            password: adminPassword.trim(),
          }),
        });
        data = await res.json().catch(() => null);
      }

      if (!data) {
        throw new Error('Sin respuesta del servidor');
      }

      if (data.success && data.user) {
        if (onClearNotice) onClearNotice();
        if (data.token) {
          sessionStorage.setItem('camarca_token', data.token);
          localStorage.setItem('camarca_token', data.token);
        }
        sessionStorage.setItem('camarca_id', data.user.cedulaOrNit || cleanId);
        sessionStorage.setItem('camarca_role', data.user.role || 'expendio');

        // Super-Admin 1094269932 can choose role; Clean Admin 9005042417 goes straight to clean Admin panel
        if (!data.isCleanAdmin && (normalizedDigits === '1094269932' || isTextAdmin || data.isMultiRoleAdmin || data.canSelectRole)) {
          setPendingAdminUser(data.user);
        } else {
          await onLoginSuccess(data.user);
        }
      } else {
        if (data.error === 'INVALID_JSON_RESPONSE') {
          setErrorMsg('El servidor está inicializando la sesión. Por favor pulsa Ingresar nuevamente.');
          setShowWhatsAppHelp(false);
        } else if (data.requiresPassword) {
          setPasswordStepRequired(true);
          setErrorMsg(data.message || 'Por seguridad, ingresa la contraseña de administrador.');
          setShowWhatsAppHelp(false);
        } else if (data.inconsistencia || data.error === 'CEDULA_DUPLICADA_INCONSISTENCIA') {
          setErrorMsg(
            data.message + (data.detalles ? ` ${data.detalles}` : '')
          );
          setShowWhatsAppHelp(true);
        } else {
          setErrorMsg(
            data.message || 'No se encontró ningún registro para el número de cédula ingresado. Verifica tus datos o contáctate con el administrador.'
          );
          setShowWhatsAppHelp(true);
        }
      }
    } catch (err) {
      console.error('Error durante el inicio de sesión:', err);
      setErrorMsg('Error de conexión con el servidor. Verifica tus datos o contáctate con el administrador.');
      setShowWhatsAppHelp(true);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectRole = async (chosenRole: Role) => {
    if (!pendingAdminUser) return;
    if (chosenRole === 'expendio' && typeof window !== 'undefined' && typeof (window as any).clearAppCache === 'function') {
      try {
        await (window as any).clearAppCache();
      } catch {}
    }
    const finalSession: UserSession = {
      ...pendingAdminUser,
      role: chosenRole,
    };
    await onLoginSuccess(finalSession);
  };

  const whatsappMessage = encodeURIComponent(
    `Hola, necesito verificación o soporte para ingresar al sistema CAMARCA 4-72. Mi número de identificación es: ${inputVal.trim() || 'No especificado'}`
  );
  const whatsappUrl = `https://wa.me/573182822512?text=${whatsappMessage}`;

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-8 bg-slate-950/40">
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl overflow-hidden p-6 sm:p-8">
        
        {/* VIEW 1: Role Selection for Super-Admin 1094269932 */}
        {pendingAdminUser ? (
          <div className="space-y-5 animate-in fade-in duration-200">
            <div className="text-center">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-amber-400/10 border border-amber-400/20 text-amber-400 mb-3">
                <ShieldCheck className="w-7 h-7" />
              </div>
              <h2 className="text-xl font-bold text-slate-100 tracking-tight">
                Bienvenido Administrador
              </h2>
              <p className="text-xs text-amber-400/90 font-medium mt-0.5">
                Cédula: 1094269932 • Acceso Multi-Rol Habilitado
              </p>
              <p className="text-xs text-slate-400 mt-2">
                Selecciona en qué módulo deseas ingresar hoy:
              </p>
            </div>

            <div className="space-y-3 pt-2">
              {/* Option 1: Administrador */}
              <button
                type="button"
                onClick={() => handleSelectRole('admin')}
                className="w-full text-left bg-slate-950/80 hover:bg-slate-800/90 border border-amber-500/30 hover:border-amber-400 p-4 rounded-xl transition-all group flex items-center justify-between cursor-pointer"
              >
                <div className="flex items-center space-x-3.5">
                  <div className="w-10 h-10 rounded-lg bg-amber-400/10 border border-amber-400/20 text-amber-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-100 group-hover:text-amber-300 transition-colors">
                      Módulo Administrador
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Gestión total de expendios, pagos, historial, trazabilidad y control.
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-amber-400 transition-colors shrink-0 ml-2" />
              </button>

              {/* Option 2: Expendio */}
              <button
                type="button"
                onClick={() => handleSelectRole('expendio')}
                className="w-full text-left bg-slate-950/80 hover:bg-slate-800/90 border border-emerald-500/30 hover:border-emerald-400 p-4 rounded-xl transition-all group flex items-center justify-between cursor-pointer"
              >
                <div className="flex items-center space-x-3.5">
                  <div className="w-10 h-10 rounded-lg bg-emerald-400/10 border border-emerald-400/20 text-emerald-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Store className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-100 group-hover:text-emerald-300 transition-colors">
                      Módulo Expendio
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Cargue de cuentas de cobro escaneadas y actualización de datos de tu punto.
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-emerald-400 transition-colors shrink-0 ml-2" />
              </button>

              {/* Option 3: Cliente 4-72 */}
              <button
                type="button"
                onClick={() => handleSelectRole('cliente')}
                className="w-full text-left bg-slate-950/80 hover:bg-slate-800/90 border border-sky-500/30 hover:border-sky-400 p-4 rounded-xl transition-all group flex items-center justify-between cursor-pointer"
              >
                <div className="flex items-center space-x-3.5">
                  <div className="w-10 h-10 rounded-lg bg-sky-400/10 border border-sky-400/20 text-sky-400 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-100 group-hover:text-sky-300 transition-colors">
                      Módulo Cliente 4-72
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Visualización de relación de pagos, cuentas validadas y reportes consolidados.
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-sky-400 transition-colors shrink-0 ml-2" />
              </button>
            </div>

            <div className="pt-2 text-center">
              <button
                type="button"
                onClick={() => setPendingAdminUser(null)}
                className="text-xs text-slate-500 hover:text-slate-300 underline cursor-pointer"
              >
                Volver a ingresar otra identificación
              </button>
            </div>
          </div>
        ) : (
          /* VIEW 2: Standard Identification Entry Form */
          <>
            <div className="text-center mb-6">
              <div className="inline-flex items-center justify-center w-24 h-24 rounded-2xl bg-white border border-amber-400/30 shadow-lg p-1.5 mb-3 overflow-hidden">
                <img
                  src={CAMARCA_LOGO_SRC}
                  alt="CAMARCA Soluciones Logísticas"
                  className="w-full h-full object-contain"
                  draggable={false}
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (!img.dataset.fallbackTried) {
                      img.dataset.fallbackTried = '1';
                      img.src = CAMARCA_LOGO_PUBLIC_URL;
                    }
                  }}
                />
              </div>
              <h2 className="text-2xl font-bold text-slate-100 tracking-tight">Acceso al Sistema</h2>
              <p className="text-xs text-slate-400 mt-1">
                Ingresa tu número de identificación o Cédula para acceder a tu módulo correspondiente
              </p>
            </div>

            {/* Error message box with verification guidance */}
            {errorMsg && (
              <div className="mb-4 p-3.5 rounded-xl bg-red-950/60 border border-red-800 text-red-200 text-xs space-y-2">
                <div className="flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="font-medium leading-relaxed">{errorMsg}</span>
                </div>
              </div>
            )}

            {/* WhatsApp direct assistance box when ID is invalid or not registered */}
            {showWhatsAppHelp && (
              <div className="mb-5 p-4 rounded-xl bg-emerald-950/40 border border-emerald-800/80 space-y-2.5">
                <div className="flex items-center space-x-2 text-emerald-300 text-xs font-semibold">
                  <HelpCircle className="w-4 h-4 text-emerald-400" />
                  <span>¿Necesitas soporte o no estás registrado?</span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  Verifica que no tengas espacios ni puntos en tu número de cédula. Si eres un nuevo expendio o contratista, comunícate directamente con el administrador para habilitar tu acceso.
                </p>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 px-3.5 rounded-xl text-xs flex items-center justify-center space-x-2 shadow-lg transition-colors cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Enviar mensaje a WhatsApp (3182822512)</span>
                </a>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Cédula / NIT
                </label>
                <input
                  type="text"
                  value={inputVal}
                  onChange={(e) => {
                    setInputVal(e.target.value);
                    const valTrim = e.target.value.trim().toLowerCase();
                    const isTextAdm = valTrim === 'admin' || valTrim === 'administrador';
                    const nextDigits = e.target.value.replace(/\D/g, '');
                    const isNextSpecialId =
                      isTextAdm ||
                      nextDigits === '1094269932' ||
                      nextDigits === '9005042417' ||
                      nextDigits === '900504241' ||
                      nextDigits === '9000629179' ||
                      nextDigits === '900062917';
                    if (!isNextSpecialId) {
                      setPasswordStepRequired(false);
                      setAdminPassword('');
                    }
                  }}
                  placeholder="Ingrese su número de Cédula"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400 focus:border-transparent font-mono shadow-inner"
                  autoFocus
                />
              </div>

              {requiresAdditionalPassword && (
                <div
                  className={`animate-in fade-in duration-150 space-y-1.5 p-3.5 rounded-xl border ${
                    isCliente472NitTyped
                      ? 'bg-sky-500/5 border-sky-500/35'
                      : 'bg-amber-500/5 border-amber-500/30'
                  }`}
                >
                  <label
                    className={`flex items-center space-x-1.5 text-xs font-bold ${
                      isCliente472NitTyped ? 'text-sky-300' : 'text-amber-300'
                    }`}
                  >
                    <Lock className={`w-3.5 h-3.5 ${isCliente472NitTyped ? 'text-sky-400' : 'text-amber-400'}`} />
                    <span>
                      {isCliente472NitTyped
                        ? 'Contraseña Adicional — Cliente 4-72'
                        : 'Contraseña Adicional de Administrador'}
                    </span>
                  </label>
                  {isCliente472NitTyped && (
                    <p className="text-[11px] text-slate-400">
                      Usuario de consulta: <span className="text-slate-200 font-semibold">Luis Carlos Niño</span> • Supervisor Expendios Oriente
                    </p>
                  )}
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder={
                        isCliente472NitTyped
                          ? 'Ingrese la contraseña adicional (cédula supervisor)'
                          : 'Ingrese la contraseña de administrador'
                      }
                      className={`w-full bg-slate-950 rounded-xl pl-4 pr-10 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:border-transparent font-mono shadow-inner border ${
                        isCliente472NitTyped
                          ? 'border-sky-500/40 focus:ring-sky-400'
                          : 'border-amber-500/40 focus:ring-amber-400'
                      }`}
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className={`absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer ${
                        isCliente472NitTyped ? 'hover:text-sky-300' : 'hover:text-amber-300'
                      }`}
                      title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold py-3.5 px-4 rounded-xl shadow-lg transition-all flex items-center justify-center space-x-2 cursor-pointer active:scale-[0.99] disabled:opacity-75 tracking-wider uppercase"
              >
                {loading ? (
                  <span className="font-bold flex items-center justify-center space-x-2">
                    <span>Verificando acceso...</span>
                  </span>
                ) : (
                  <>
                    <span>INGRESAR</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500">
              <span>CAMARCA S.A.S. • 4-72</span>
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-emerald-400 hover:underline flex items-center space-x-1"
              >
                <MessageCircle className="w-3 h-3" />
                <span>WhatsApp Soporte</span>
              </a>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { ShieldCheck, Lock, Mail, KeyRound, AlertCircle, LogOut, ArrowRight } from 'lucide-react';
import {
  logOutAdmin,
  sendAdminPasswordReset,
  signInWithAdminEmail,
  signInWithGoogle,
} from '../lib/firebase';
import { useSchoolData } from '../context/SchoolDataContext';
import { DEFAULT_LOGO_PATH, LOGIN_CAMPUS_BACKDROP } from '../types/models';
import { PWAInstallButton } from '../components/PWAInstallButton';

export const LoginPage: React.FC = () => {
  const { user, authDenialReason, isOnline } = useSchoolData();
  const [mode, setMode] = useState<'signin' | 'forgot'>('signin');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setErrorMsg(
          `Domain "${host}" is not yet authorized in Firebase. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains, then try again.`
        );
      } else if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('Sign-in popup was closed before completing.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('Please enter both Admin Email and Password.');
      return;
    }
    setBusy(true);
    try {
      await signInWithAdminEmail(email, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      if (msg.includes('operation-not-allowed') || msg.includes('configuration-not-found')) {
        setErrorMsg(
          'Email/Password sign-in is not yet enabled in Firebase Console. Use Google Sign-In above, or enable Email/Password under Firebase Console → Authentication → Sign-in method.'
        );
      } else if (msg.includes('invalid-credential') || msg.includes('wrong-password') || msg.includes('user-not-found')) {
        setErrorMsg('Invalid Admin Email or Password. Please verify your credentials.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setErrorMsg('Enter your registered Admin email address.');
      return;
    }
    setBusy(true);
    try {
      await sendAdminPasswordReset(email);
      setInfoMsg('Password reset instructions have been sent to your registered Admin email.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send reset email.';
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12">
      {/* Left Institutional Architectural Panel */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 relative bg-[#0F2544] overflow-hidden flex-col justify-between p-12 text-white">
        <img
          src={LOGIN_CAMPUS_BACKDROP}
          alt="School campus architecture"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-35"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B1C34] via-[#0F2544]/75 to-[#0F2544]/60" />

        <div className="relative z-10 flex items-center gap-3.5">
          <img
            src={DEFAULT_LOGO_PATH}
            alt="ScholarLedger Crest"
            referrerPolicy="no-referrer"
            className="w-11 h-11 rounded-full object-cover ring-2 ring-white/25 bg-white"
          />
          <span className="text-xl font-semibold tracking-tight font-display">ScholarLedger</span>
        </div>

        <div className="relative z-10 max-w-xl">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight text-balance">
            Accurate school fee accounting, online and offline.
          </h1>
          <p className="mt-4 text-base text-slate-200 leading-relaxed">
            Manage admissions, class-wise fee structures, partial payments, four-up A4 receipts, and cloud backups with automatic multi-browser synchronization.
          </p>

          <div className="mt-10 grid grid-cols-3 gap-6 pt-8 border-t border-white/15">
            <div>
              <p className="text-xs text-sky-300 font-medium">Offline-First Storage</p>
              <p className="mt-1 text-sm text-white/90">IndexedDB queue syncs cleanly on reconnect</p>
            </div>
            <div>
              <p className="text-xs text-sky-300 font-medium">Financial Integrity</p>
              <p className="mt-1 text-sm text-white/90">Immutable payments & frozen fee history</p>
            </div>
            <div>
              <p className="text-xs text-sky-300 font-medium">4-Up A4 Printing</p>
              <p className="mt-1 text-sm text-white/90">Four distinct receipts per A4 sheet</p>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-300">
          <span>School Fee Administration Portal</span>
          <span>Private Per-Gmail Workspace</span>
        </div>
      </div>

      {/* Right Authentication Form Panel */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-between p-6 sm:p-12 bg-white">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 lg:hidden">
            <img
              src={DEFAULT_LOGO_PATH}
              alt="ScholarLedger"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-full object-cover border border-slate-200"
            />
            <span className="text-lg font-bold text-[#0F2544] font-display">ScholarLedger</span>
          </div>
          <div className="ml-auto">
            <PWAInstallButton compact />
          </div>
        </div>

        <div className="max-w-md w-full mx-auto my-auto py-8">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <ShieldCheck className="w-4 h-4 text-[#0F2544]" />
            <span>Administrator Authentication</span>
            {!isOnline && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-semibold">Offline</span>
              </>
            )}
          </div>

          <h2 className="mt-2 text-2xl font-semibold text-slate-900 tracking-tight">
            {mode === 'signin' ? 'Sign in to ScholarLedger' : 'Reset Admin Password'}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            {mode === 'signin'
              ? 'Sign in with your Gmail account to access your private School Fee Management workspace.'
              : 'Enter your email address to receive a password reset link.'}
          </p>

          {/* Unauthorized User Block */}
          {user && authDenialReason && (
            <div className="mt-6 rounded-lg border border-red-200 bg-red-50 p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div className="text-sm text-red-800">
                  <p className="font-semibold">Email Verification Required</p>
                  <p className="mt-1 leading-relaxed">{authDenialReason}</p>
                  <button
                    type="button"
                    onClick={() => logOutAdmin()}
                    className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:text-red-900 underline"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out and switch account
                  </button>
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="mt-5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-sm text-red-800 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
              {infoMsg}
            </div>
          )}

          {mode === 'signin' ? (
            <div className="mt-7 space-y-5">
              {/* Primary Google / Gmail Sign-In */}
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-lg bg-[#0F2544] hover:bg-[#173560] text-white text-sm font-medium transition-colors disabled:opacity-60"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1H12v2.98h5.35c-.24 1.38-1.66 4.05-5.35 4.05-3.22 0-5.84-2.67-5.84-5.96S8.78 6.2 12 6.2c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.67 3.64 14.54 2.7 12 2.7 6.97 2.7 2.9 6.77 2.9 11.8s4.07 9.1 9.1 9.1c5.25 0 8.73-3.69 8.73-8.89 0-.6-.06-1.05-.15-1.51Z"
                  />
                </svg>
                {busy ? 'Signing in...' : 'Continue with Google (Gmail)'}
              </button>

              <p className="text-xs text-slate-500 leading-relaxed">
                Any Gmail account can sign in. Your students, fee structures, receipts, and backups are stored in your own private cloud workspace.
              </p>

              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowEmailForm((prev) => !prev);
                    setErrorMsg(null);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-[#0F2544] transition-colors"
                >
                  {showEmailForm ? 'Hide Email & Password Sign-In' : 'Use Email & Password instead (optional)'}
                </button>
              </div>

              {showEmailForm && (
                <form onSubmit={handleEmailSignIn} className="space-y-4 pt-1">
                  <div>
                    <label htmlFor="admin-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                      Admin ID / Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="admin-email"
                        type="email"
                        autoComplete="username"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="admin@school.edu"
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-[#0F2544]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="admin-password" className="block text-xs font-medium text-slate-700">
                        Password
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setErrorMsg(null);
                          setInfoMsg(null);
                        }}
                        className="text-xs font-medium text-sky-700 hover:text-sky-900"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="admin-password"
                        type="password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-[#0F2544]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors disabled:opacity-60"
                  >
                    Sign In with Email
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              )}
            </div>
          ) : (
            <form onSubmit={handleForgotPassword} className="mt-7 space-y-4">
              <div>
                <label htmlFor="reset-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Registered Admin Email
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reset-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@school.edu"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-[#0F2544]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full px-4 py-2.5 rounded-lg bg-[#0F2544] hover:bg-[#173560] text-white text-sm font-medium transition-colors"
              >
                {busy ? 'Sending...' : 'Send Password Reset Link'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className="w-full py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Back to Admin Sign In
              </button>
            </form>
          )}
        </div>

        <p className="text-xs text-slate-400 text-center">
          Protected by Firebase Authentication &amp; Per-Account Firestore Isolation.
        </p>
      </div>
    </div>
  );
};

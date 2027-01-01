import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, HelpCircle, KeyRound, Lock, RefreshCw, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, ApiError } from '../lib/api';
import { Modal } from '../components/ui/SharedComponents';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const timedOut = searchParams.get('timeout') === '1';
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const [captchaImage, setCaptchaImage] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaLoading, setCaptchaLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDemoAccounts, setShowDemoAccounts] = useState(false);

  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true);
    try {
      const res = await apiRequest<{ captcha_id: string; image_data_url: string }>(
        '/auth/captcha',
        { method: 'GET' },
        false
      );
      setCaptchaId(res.captcha_id);
      setCaptchaImage(res.image_data_url);
      setCaptchaAnswer('');
    } catch {
      setCaptchaImage('');
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCaptcha();
  }, [loadCaptcha]);

  // Offline Chain-of-Command Forgot Password Modal
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotReason, setForgotReason] = useState('');
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [forgotResult, setForgotResult] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    setForgotResult(null);
    setForgotSubmitting(true);
    try {
      const res = await apiRequest<{ detail: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({
          username: forgotUsername.trim(),
          reason: forgotReason.trim(),
        }),
      });
      setForgotResult(res.detail);
      setForgotUsername('');
      setForgotReason('');
    } catch (err) {
      setForgotError(
        err instanceof ApiError ? err.message : 'Unable to submit password reset request.'
      );
    } finally {
      setForgotSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const loggedInUser = await login(username, password, captchaId, captchaAnswer);
      if (loggedInUser.role === 'SUPER_ADMIN') {
        navigate('/super-admin/dashboard', { replace: true });
      } else if (loggedInUser.role === 'ADMIN') {
        navigate('/admin/dashboard', { replace: true });
      } else {
        navigate('/user/dashboard', { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach authentication service.');
      }
      // CAPTCHA is single-use: always issue a fresh challenge after any failed login
      await loadCaptcha();
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError(null);
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <div className="ceremonial-divider w-full" />

      <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md">
          <div className="card-surface overflow-hidden shadow-elevated">
            {/* Regimental Header with Indian Army Logo (Login Portal Only) */}
            <div className="bg-chrome px-6 py-6 border-b border-khakiborder text-center">
              <img
                src="/assets/indian-army-logo.svg"
                alt="Indian Army Crest"
                className="w-20 h-20 mx-auto object-contain mb-3"
              />
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-crimson">
                HQ Central Command
              </p>
              <h1 className="text-2xl font-extrabold tracking-[0.18em] text-ink mt-1">
                PARAKH
              </h1>
              <p className="text-xs font-medium text-muted mt-1">
                Portal for Assessment, Review & Analysis of Key Hardware
              </p>
              <div className="w-16 h-0.5 bg-gold mx-auto mt-3" />
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {timedOut && !error && (
                <div className="p-3 rounded-lg bg-gold/15 border border-gold/50 text-xs font-semibold text-ink">
                  You were automatically signed out after 10 minutes of inactivity. Please sign in again.
                </div>
              )}
              {error && (
                <div className="p-3 rounded bg-crimson/10 border border-crimson/40 text-xs font-semibold text-crimson">
                  {error}
                </div>
              )}

              <div>
                <label className="label-text" htmlFor="username">
                  Service Username
                </label>
                <input
                  id="username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter assigned username"
                  className="input-field"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="label-text" htmlFor="password">
                    Credential / Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotUsername(username);
                      setForgotReason('');
                      setForgotResult(null);
                      setForgotError(null);
                      setForgotOpen(true);
                    }}
                    className="text-xs font-semibold text-olive hover:underline mb-1 flex items-center gap-1"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    Forgot Password?
                  </button>
                </div>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="input-field"
                />
              </div>

              <div>
                <label className="label-text" htmlFor="captcha-input">
                  Security Verification (CAPTCHA)
                </label>
                <div className="flex items-center gap-2 mb-2">
                  <div className="h-12 flex-1 rounded-lg border border-khakiborder bg-subtle flex items-center justify-center overflow-hidden select-none">
                    {captchaImage ? (
                      <img
                        src={captchaImage}
                        alt="Security CAPTCHA"
                        className="h-full w-auto object-contain"
                        draggable={false}
                      />
                    ) : (
                      <span className="text-xs text-muted">
                        {captchaLoading ? 'Generating...' : 'Unavailable'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={loadCaptcha}
                    disabled={captchaLoading}
                    title="Refresh CAPTCHA"
                    aria-label="Refresh CAPTCHA"
                    className="h-12 w-12 shrink-0 rounded-lg border border-khakiborder bg-subtle hover:bg-chrome text-ink flex items-center justify-center transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 ${captchaLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
                <input
                  id="captcha-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={8}
                  required
                  value={captchaAnswer}
                  onChange={(e) => setCaptchaAnswer(e.target.value.toUpperCase())}
                  placeholder="Enter 5-character code"
                  className="input-field tracking-[0.22em] font-semibold uppercase"
                />
              </div>

              <button type="submit" disabled={submitting || !captchaId} className="btn-primary w-full py-2.5">
                <Lock className="w-4 h-4" />
                {submitting ? 'Authenticating...' : 'Authenticate & Enter Portal'}
              </button>

              <div className="pt-2 border-t border-khakiborder">
                <button
                  type="button"
                  onClick={() => setShowDemoAccounts(!showDemoAccounts)}
                  className="text-xs font-semibold text-muted hover:text-ink flex items-center gap-1.5"
                >
                  <KeyRound className="w-3.5 h-3.5 text-olive" />
                  {showDemoAccounts ? 'Hide' : 'Show'} Seeded Role Evaluation Accounts
                </button>

                {showDemoAccounts && (
                  <div className="mt-2.5 p-3 rounded bg-subtle border border-khakiborder space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-ink">Super Admin:</span>{' '}
                        <code className="text-muted">superadmin</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => quickFill('superadmin', 'SuperAdmin@2026!')}
                        className="px-2 py-0.5 rounded bg-sage-bg text-sage-text font-semibold border border-olive/30 hover:bg-olive hover:text-white transition-colors"
                      >
                        Fill
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-ink">Admin A (Signals):</span>{' '}
                        <code className="text-muted">admin_signals</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => quickFill('admin_signals', 'Admin@2026!')}
                        className="px-2 py-0.5 rounded bg-sage-bg text-sage-text font-semibold border border-olive/30 hover:bg-olive hover:text-white transition-colors"
                      >
                        Fill
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-ink">Admin B (Infantry):</span>{' '}
                        <code className="text-muted">admin_infantry</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => quickFill('admin_infantry', 'Admin@2026!')}
                        className="px-2 py-0.5 rounded bg-sage-bg text-sage-text font-semibold border border-olive/30 hover:bg-olive hover:text-white transition-colors"
                      >
                        Fill
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-ink">Field User (Signals):</span>{' '}
                        <code className="text-muted">user_sig1</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => quickFill('user_sig1', 'User@2026!')}
                        className="px-2 py-0.5 rounded bg-sage-bg text-sage-text font-semibold border border-olive/30 hover:bg-olive hover:text-white transition-colors"
                      >
                        Fill
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-ink">Field User (Infantry):</span>{' '}
                        <code className="text-muted">user_inf1</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => quickFill('user_inf1', 'User@2026!')}
                        className="px-2 py-0.5 rounded bg-sage-bg text-sage-text font-semibold border border-olive/30 hover:bg-olive hover:text-white transition-colors"
                      >
                        Fill
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-ink">Sub-User (Signals):</span>{' '}
                        <code className="text-muted">sub_sig1_a</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => quickFill('sub_sig1_a', 'User@2026!')}
                        className="px-2 py-0.5 rounded bg-sage-bg text-sage-text font-semibold border border-olive/30 hover:bg-olive hover:text-white transition-colors"
                      >
                        Fill
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-ink">Sub-User (Infantry):</span>{' '}
                        <code className="text-muted">sub_inf1_a</code>
                      </div>
                      <button
                        type="button"
                        onClick={() => quickFill('sub_inf1_a', 'User@2026!')}
                        className="px-2 py-0.5 rounded bg-sage-bg text-sage-text font-semibold border border-olive/30 hover:bg-olive hover:text-white transition-colors"
                      >
                        Fill
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </form>
          </div>

          <div className="mt-4 flex items-center justify-center gap-2 text-xs text-muted">
            <Shield className="w-3.5 h-3.5 text-olive" />
            <span>Role-Based Access Control • Session Audited • Air-Gap Ready</span>
          </div>
        </div>
      </div>

      {/* Offline Chain-of-Command Password Reset Request Modal */}
      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Request Password Reset"
        subtitle="Air-gapped chain-of-command recovery — forwarded to your supervising administrator."
        maxWidth="max-w-md"
      >
        {forgotResult ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded bg-sage-bg border border-olive/30 text-sm text-sage-text flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Request Logged</p>
                <p className="text-xs mt-1">{forgotResult}</p>
              </div>
            </div>
            <p className="text-xs text-muted">
              Once approved, your supervising administrator will provide a one-time temporary
              password via official channel. You will be prompted to set a new private password on
              first login.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="btn-primary"
              >
                Return to Login
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            {forgotError && (
              <div className="p-3 rounded bg-crimson/10 border border-crimson/40 text-xs font-semibold text-crimson">
                {forgotError}
              </div>
            )}
            <div className="p-3 rounded bg-subtle border border-khakiborder text-xs text-muted">
              All password reset requests (for both <strong className="text-ink">Field Users</strong>{' '}
              and <strong className="text-ink">Formation Admins</strong>) are reviewed and approved
              exclusively by <strong className="text-ink">HQ Super Admin</strong>.
            </div>
            <div>
              <label className="label-text">Service Username *</label>
              <input
                type="text"
                required
                minLength={2}
                value={forgotUsername}
                onChange={(e) => setForgotUsername(e.target.value)}
                placeholder="Enter your assigned username"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Unit / Contact Remark (Optional)</label>
              <textarea
                rows={2}
                maxLength={400}
                value={forgotReason}
                onChange={(e) => setForgotReason(e.target.value)}
                placeholder="e.g., Unit designation or extension number for callback"
                className="input-field"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForgotOpen(false)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" disabled={forgotSubmitting} className="btn-primary">
                {forgotSubmitting ? 'Submitting...' : 'Submit Reset Request'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

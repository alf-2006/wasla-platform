import { translate, useLocale } from '../../i18n';
import { useState } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { supabase } from '../../lib/supabase/client';
import { toast } from '../../store/toast';

type PasswordErrorField = 'password' | 'confirm' | 'both' | null;

interface AdminChangePasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AdminChangePasswordModal({ isOpen, onClose }: AdminChangePasswordModalProps) {
  useLocale();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<PasswordErrorField>(null);
  const [saving, setSaving] = useState(false);
  const isDirty = !saving && Boolean(password || confirmPassword);
  const formId = 'admin-change-password-form';

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setError('');
    setErrorField(null);

    if (password.length < 8) {
      setError(translate('كلمة المرور يجب أن تكون 8 أحرف على الأقل.'));
      setErrorField('password');
      return;
    }

    if (password !== confirmPassword) {
      setError(translate('تأكيد كلمة المرور غير مطابق.'));
      setErrorField('confirm');
      return;
    }

    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      toast.success(translate('تم تغيير كلمة المرور بنجاح.'));
      setPassword('');
      setConfirmPassword('');
      setErrorField(null);
      onClose();
    } catch {
      setError(translate('تعذر حفظ كلمة المرور الجديدة. حاول مرة أخرى.'));
      setErrorField('both');
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (saving) return;
    setError('');
    setErrorField(null);
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={translate('تغيير كلمة المرور')}
      subtitle={translate('أدخل كلمة المرور الجديدة لحسابك الإداري')}
      icon={<KeyRound size={20} className="text-primary dark:text-link" />}
      maxWidth="md"
      dirty={isDirty}
      footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={handleClose} disabled={saving}>{translate('إلغاء')}</Button>
        <Button type="submit" form={formId} icon={<Lock size={16} />} isLoading={saving} loadingText={translate('جاري الحفظ...')}>{translate('حفظ كلمة المرور')}</Button>
      </div>}
    >
      {error && (
        <div id="admin-change-password-error" className="mb-4 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs font-bold text-red-500" role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="grid gap-3" noValidate aria-busy={saving || undefined}>
        <div className="grid gap-1.5">
          <label htmlFor="new-admin-password" className="text-xs font-bold text-[var(--text)]">{translate('كلمة المرور الجديدة')}</label>
          <span className="auth-input-wrap">
            <input
              id="new-admin-password"
              type={showPassword ? 'text' : 'password'}
              dir="ltr"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              disabled={saving}
              onChange={(event) => { setPassword(event.target.value); if (error) { setError(''); setErrorField(null); } }}
              aria-invalid={errorField === 'password' || errorField === 'both' || undefined}
              aria-describedby={error && (errorField === 'password' || errorField === 'both') ? 'admin-change-password-error' : undefined}
              placeholder={translate('8 أحرف على الأقل')}
              className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-start text-sm placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
            />
            <button type="button" className="auth-password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? `${translate('خبّي كلمة المرور')} — ${translate('كلمة المرور الجديدة')}` : `${translate('ورّي كلمة المرور')} — ${translate('كلمة المرور الجديدة')}`} aria-pressed={showPassword} disabled={saving}>{showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
          </span>
        </div>

        <div className="grid gap-1.5">
          <label htmlFor="confirm-admin-password" className="text-xs font-bold text-[var(--text)]">{translate('تأكيد كلمة المرور')}</label>
          <span className="auth-input-wrap">
            <input
              id="confirm-admin-password"
              type={showConfirmPassword ? 'text' : 'password'}
              dir="ltr"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              disabled={saving}
              onChange={(event) => { setConfirmPassword(event.target.value); if (error) { setError(''); setErrorField(null); } }}
              aria-invalid={errorField === 'confirm' || errorField === 'both' || undefined}
              aria-describedby={error && (errorField === 'confirm' || errorField === 'both') ? 'admin-change-password-error' : undefined}
              placeholder={translate('أعد كتابة كلمة المرور')}
              className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-start text-sm placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
            />
            <button type="button" className="auth-password-toggle" onClick={() => setShowConfirmPassword((value) => !value)} aria-label={showConfirmPassword ? `${translate('خبّي كلمة المرور')} — ${translate('تأكيد كلمة المرور')}` : `${translate('ورّي كلمة المرور')} — ${translate('تأكيد كلمة المرور')}`} aria-pressed={showConfirmPassword} disabled={saving}>{showConfirmPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
          </span>
        </div>
      </form>
    </Modal>
  );
}

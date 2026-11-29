import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Clock, Play, Save } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import {
  fetchReminderSettings,
  runWhatsAppRemindersNow,
  saveReminderSettings,
  type ReminderSettings,
} from './api';

const WINDOW_CHOICES = [48, 24, 12, 6, 3, 1];
const MAX_WINDOWS = 4;

export function ReminderSettingsCard({ schedulerReady }: { schedulerReady?: boolean }) {
  useLocale();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['reminder-settings'],
    queryFn: fetchReminderSettings,
    retry: false,
  });

  const [form, setForm] = useState<ReminderSettings>({
    enabled: false,
    hours_before: [24, 3],
    send_whatsapp: true,
    send_push: true,
    quiet_hours_start: 23,
    quiet_hours_end: 8,
    reminder_template: '',
    updated_at: null,
  });
  /** ملاحظة داخلية لما المستخدم يحاول يختار موعد زيادة عن الحد */
  const [windowNotice, setWindowNotice] = useState<string | null>(null);

  useEffect(() => {
    if (query.data) setForm(query.data);
  }, [query.data]);

  // بداية = نهاية تعني نافذة صفرية — تحذير بدل حفظ صامت لإعداد غير منطقي
  const quietHoursInvalid = form.quiet_hours_start === form.quiet_hours_end;
  const dirty = Boolean(query.data) && JSON.stringify([
    form.enabled, form.hours_before, form.send_whatsapp, form.send_push,
    form.quiet_hours_start, form.quiet_hours_end, form.reminder_template,
  ]) !== JSON.stringify([
    query.data?.enabled, query.data?.hours_before, query.data?.send_whatsapp, query.data?.send_push,
    query.data?.quiet_hours_start, query.data?.quiet_hours_end, query.data?.reminder_template,
  ]);

  const saveMutation = useMutation({
    mutationFn: () => saveReminderSettings({
      enabled: form.enabled,
      hours_before: form.hours_before,
      send_whatsapp: form.send_whatsapp,
      send_push: form.send_push,
      quiet_hours_start: form.quiet_hours_start,
      quiet_hours_end: form.quiet_hours_end,
      reminder_template: form.reminder_template,
    }),
    onSuccess: (updated) => {
      // دمج بدل استبدال: استجابة ناقصة أو null ما تكسرش العرض
      setForm((prev) => ({ ...prev, ...updated }));
      void queryClient.invalidateQueries({ queryKey: ['reminder-settings'] });
      toast.success(translate("تم حفظ إعدادات التذكيرات التلقائية."));
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : translate("تعذر حفظ إعدادات التذكيرات."));
    },
  });

  const runNowMutation = useMutation({
    mutationFn: () => runWhatsAppRemindersNow({ ignoreQuietHours: true, ignoreEnabled: true }),
    onSuccess: (res) => {
      if (res.skippedReason) {
        toast.warning(res.skippedReason);
      } else {
        toast.success(
          translate("تم فحص {p0} مهمة: تذكيرات واتساب {p1}، إشعارات فورية {p2}.", {
            p0: res.tasksScanned,
            p1: res.whatsappQueued,
            p2: res.pushSent,
          }),
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-campaigns'] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : translate("تعذر تشغيل فحص التذكيرات."));
    },
  });

  const toggleHour = (h: number) => {
    setForm((prev) => {
      const exists = prev.hours_before.includes(h);
      if (exists && prev.hours_before.length === 1) return prev;
      if (!exists && prev.hours_before.length >= MAX_WINDOWS) {
        setWindowNotice(translate("الحد الأقصى {p0} مواعيد — شيل موعد قبل ما تضيف واحد جديد.", { p0: MAX_WINDOWS }));
        return prev;
      }
      setWindowNotice(null);
      const next = exists
        ? prev.hours_before.filter((x) => x !== h)
        : [...prev.hours_before, h].sort((a, b) => b - a);
      return { ...prev, hours_before: next };
    });
  };

  return (
    <Card className="grid min-w-0 gap-4" dir={localeDirection()}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link">
            <Bell size={18} aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-base font-bold text-[var(--text)]">{translate("التذكيرات التلقائية قبل الموعد النهائي")}</h3>
            <p className="mt-0.5 text-xs leading-5 text-[var(--text-muted)]">
              {translate("تنبيه تلقائي للأعضاء اللي لسه مسلّموش بس، بدون تكرار لنفس الموعد.")}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          isLoading={runNowMutation.isPending}
          loadingText={translate("بنفحص المهام...")}
          icon={<Play size={14} aria-hidden="true" />}
          onClick={() => runNowMutation.mutate()}
        >
          {translate("تشغيل الفحص الآن")}
        </Button>
      </div>

      {schedulerReady === false && (
        <p role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-6 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          {translate("للتشغيل التلقائي في الخلفية على Railway، أضف مفتاح الخدمة الإداري لـ Supabase في إعدادات خدمة whatsapp-bridge (زر «تشغيل الفحص الآن» يعمل فوراً بحسابك).")}
        </p>
      )}

      {query.isError ? (
        <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-6 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          {(() => {
            const err = query.error as { code?: string; message?: string } | null;
            const msg = String(err?.message ?? '');
            const missingRpc = err?.code === 'PGRST202' || err?.code === '42883' || msg.includes('get_reminder_settings');
            return missingRpc
              ? translate("إعدادات التذكيرات تحتاج تطبيق هجرة قاعدة البيانات 0029 على Supabase أولاً.")
              : (msg || translate("تعذر تحميل إعدادات التذكيرات."));
          })()}
        </p>
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm font-bold">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
                className="size-5 accent-[var(--primary)]"
              />
              <span>{translate("تفعيل التذكير التلقائي")}</span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm font-bold">
              <input
                type="checkbox"
                checked={form.send_whatsapp}
                onChange={(e) => setForm((p) => ({ ...p, send_whatsapp: e.target.checked }))}
                className="size-5 accent-[var(--primary)]"
              />
              <span>{translate("إرسال عبر واتساب")}</span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm font-bold">
              <input
                type="checkbox"
                checked={form.send_push}
                onChange={(e) => setForm((p) => ({ ...p, send_push: e.target.checked }))}
                className="size-5 accent-[var(--primary)]"
              />
              <span>{translate("إرسال إشعار فوري (Push)")}</span>
            </label>
          </div>

          <div className="grid gap-2">
            <span className="flex items-center gap-1.5 text-sm font-bold text-[var(--text)]">
              <Clock size={15} aria-hidden="true" />
              {translate("مواعيد التذكير قبل انتهاء المهمة (اختر حتى {p0})", { p0: MAX_WINDOWS })}
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label={translate("مواعيد التذكير")}>
              {WINDOW_CHOICES.map((h) => {
                const active = form.hours_before.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleHour(h)}
                    className={`min-h-11 rounded-xl border px-3.5 text-sm font-bold transition ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-primary dark:text-link'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'
                    }`}
                  >
                    {translate("قبل {p0} ساعة", { p0: h })}
                  </button>
                );
              })}
            </div>
            <p className="text-xs leading-5 text-[var(--text-muted)]">
              {translate("المختار: {p0} من {p1}", { p0: form.hours_before.length, p1: MAX_WINDOWS })}
            </p>
            {windowNotice && <p role="status" className="text-xs font-bold leading-5 text-[var(--warning)]">{windowNotice}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-bold text-[var(--text-muted)]">
              <span>{translate("بداية ساعات الهدوء (توقيت القاهرة)")}</span>
              <input
                type="number"
                min={0}
                max={23}
                value={form.quiet_hours_start}
                aria-invalid={quietHoursInvalid || undefined}
                aria-describedby={quietHoursInvalid ? 'quiet-hours-error' : undefined}
                onChange={(e) => setForm((p) => ({ ...p, quiet_hours_start: Math.max(0, Math.min(23, Number(e.target.value) || 0)) }))}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-bold text-[var(--text)]"
              />
            </label>
            <label className="grid gap-1 text-xs font-bold text-[var(--text-muted)]">
              <span>{translate("نهاية ساعات الهدوء (توقيت القاهرة)")}</span>
              <input
                type="number"
                min={0}
                max={23}
                value={form.quiet_hours_end}
                aria-invalid={quietHoursInvalid || undefined}
                aria-describedby={quietHoursInvalid ? 'quiet-hours-error' : undefined}
                onChange={(e) => setForm((p) => ({ ...p, quiet_hours_end: Math.max(0, Math.min(23, Number(e.target.value) || 0)) }))}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-bold text-[var(--text)]"
              />
            </label>
            {quietHoursInvalid && (
              <p id="quiet-hours-error" role="alert" className="text-xs font-bold leading-5 text-[var(--danger)] sm:col-span-2">
                {translate("بداية ساعات الهدوء لازم تختلف عن نهايتها — غير مفيش نافذة هدوء أصلاً.")}
              </p>
            )}
          </div>

          <label className="grid gap-1.5 text-sm font-bold text-[var(--text)]">
            <span>{translate("قالب رسالة التذكير (اتركه فارغاً للقالب الافتراضي)")}</span>
            <textarea
              rows={4}
              maxLength={2000}
              value={form.reminder_template}
              onChange={(e) => setForm((p) => ({ ...p, reminder_template: e.target.value }))}
              placeholder={translate("تذكير سريع يا {الاسم_الأول}، المهمة «{عنوان_المهمة}» موعدها {الموعد_النهائي}... {رابط_البوابة}")}
              className="min-h-24 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm font-normal leading-6 text-[var(--text)]"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-[var(--text-muted)]" aria-live="polite">
              {dirty ? translate("عندك تعديلات غير محفوظة") : translate("الإعدادات مطابقة للمحفوظ")}
            </p>
            <Button
              type="button"
              icon={<Save size={16} aria-hidden="true" />}
              isLoading={saveMutation.isPending}
              loadingText={translate("بنحفظ...")}
              disabled={quietHoursInvalid}
              onClick={() => saveMutation.mutate()}
              fullOnMobile
            >
              {translate("حفظ إعدادات التذكيرات")}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

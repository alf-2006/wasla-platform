import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles, TrendingUp } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import type { Member, Note, Task } from '../../types/db';
import { useWeeklyAiDigest, type WeeklyDigestAiResult } from './api';
import { buildWeeklyDigestMetrics } from './weeklyDigest';

export function WeeklyDigestCard({
  members,
  tasks,
  notes,
  compact = false,
}: {
  members: Member[];
  tasks: Task[];
  notes: Note[];
  compact?: boolean;
}) {
  // locale في الاعتماديات لأن أسماء أسباب التراجع بتتبني بـ translatePlural
  const { locale } = useLocale();
  const digestMutation = useWeeklyAiDigest();
  const [aiResult, setAiResult] = useState<WeeklyDigestAiResult | null>(null);
  const [fallbackText, setFallbackText] = useState<string>('');

  const metrics = useMemo(() => buildWeeklyDigestMetrics(members, tasks, notes), [members, tasks, notes, locale]);

  const runDigest = async () => {
    try {
      const res = await digestMutation.mutateAsync(JSON.stringify(metrics));
      if (res.digest) {
        setAiResult(res.digest);
        setFallbackText('');
      } else {
        setAiResult(null);
        setFallbackText(res.answer);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر توليد ملخص الأسبوع الذكي."));
    }
  };

  return (
    <Card className="grid min-w-0 gap-3.5" dir={localeDirection()}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link">
            <Sparkles size={18} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-bold text-[var(--text)]">{translate("ملخص الأسبوع الذكي")}</h2>
            <p className="mt-0.5 text-xs leading-5 text-[var(--text-muted)]">
              {translate("تحليل فوري لآخر 7 أيام + اكتشاف الأعضاء اللي تفاعلهم قلّ وتوصيات المتابعة.")}
            </p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          isLoading={digestMutation.isPending}
          loadingText={translate("بنحلّل الأسبوع...")}
          icon={<Sparkles size={15} aria-hidden="true" />}
          onClick={() => void runDigest()}
        >
          {aiResult ? translate("تحديث التحليل الذكي") : translate("توليد التحليل الذكي")}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5">
          <p className="text-[11px] font-bold text-[var(--text-2)]">{translate("اعتمادات آخر 7 أيام")}</p>
          <p className="mt-0.5 font-mono text-lg font-black text-emerald-700 dark:text-emerald-300">{metrics.approvalsLast7d}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5">
          <p className="text-[11px] font-bold text-[var(--text-2)]">{translate("تسليمات متأخرة")}</p>
          <p className="mt-0.5 font-mono text-lg font-black text-[var(--danger)]">{metrics.overdueAssignments}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5">
          <p className="text-[11px] font-bold text-[var(--text-2)]">{translate("أعضاء بحاجة لمتابعة")}</p>
          <p className="mt-0.5 font-mono text-lg font-black text-amber-700 dark:text-amber-300">{metrics.atRiskMembers.length}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5">
          <p className="text-[11px] font-bold text-[var(--text-2)]">{translate("صافي بونص الأسبوع")}</p>
          <p className="mt-0.5 font-mono text-lg font-black text-primary dark:text-link">
            {metrics.netBonusLast7d >= 0 ? `+${metrics.netBonusLast7d}` : metrics.netBonusLast7d}
          </p>
        </div>
      </div>

      {metrics.atRiskMembers.length > 0 && !aiResult && (
        <div className="grid gap-1.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/30">
          <p className="flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
            <AlertTriangle size={14} aria-hidden="true" />
            {translate("أعضاء تفاعلهم متراجع أو لديهم تأخيرات:")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {metrics.atRiskMembers.slice(0, compact ? 4 : 8).map((m) => (
              <span
                key={m.memberId}
                className="rounded-full border border-amber-400/40 bg-[var(--surface)] px-2.5 py-1 font-bold text-[var(--text)]"
                title={m.reason}
              >
                {m.name} <span className="font-normal text-[var(--text-muted)]">({m.reason})</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {aiResult && (
        <div className="grid gap-3 rounded-xl border border-[var(--primary)]/25 bg-[var(--surface-2)] p-3.5 text-sm">
          <p className="flex items-center gap-2 font-bold text-[var(--text)]">
            <TrendingUp size={16} className="text-primary dark:text-link" aria-hidden="true" />
            <span>{aiResult.headline}</span>
          </p>

          {Array.isArray(aiResult.highlights) && aiResult.highlights.length > 0 && (
            <ul className="grid gap-1 text-xs leading-6 text-[var(--text-2)]">
              {aiResult.highlights.map((h, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <CheckCircle2 size={14} className="mt-1 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          )}

          {Array.isArray(aiResult.atRiskMembers) && aiResult.atRiskMembers.length > 0 && (
            <div className="grid gap-1.5">
              <p className="text-xs font-bold text-amber-800 dark:text-amber-200">{translate("متابعة مقترحة لأعضاء متراجعين:")}</p>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {aiResult.atRiskMembers.map((m, i) => (
                  <div key={i} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs">
                    <p className="font-bold text-[var(--text)]">{m.name}</p>
                    <p className="mt-0.5 text-[var(--text-muted)]">{m.reason}</p>
                    {m.suggestedAction && <p className="mt-1 font-semibold text-primary dark:text-link">{m.suggestedAction}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {Array.isArray(aiResult.recommendations) && aiResult.recommendations.length > 0 && (
            <div className="grid gap-1 border-t border-[var(--border)] pt-2.5 text-xs">
              <p className="font-bold text-[var(--text)]">{translate("توصيات الأسبوع القادم:")}</p>
              <ol className="list-inside list-decimal space-y-1 text-[var(--text-2)]">
                {aiResult.recommendations.map((r, i) => <li key={i}>{r}</li>)}
              </ol>
            </div>
          )}
        </div>
      )}

      {fallbackText && (
        <p className="whitespace-pre-line rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs leading-6 text-[var(--text-2)]">
          {fallbackText}
        </p>
      )}
    </Card>
  );
}

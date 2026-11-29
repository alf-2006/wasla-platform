import { translate, useLocale } from '../../i18n';
import { useId } from 'react';
// =====================================================
// اختيار فرق داخلية كجمهور (مهمة أو إعلان) — مكوّن مشترك
// الخادم (هجرة 0026) هو اللي بيوسّع الفرق لأعضاء ويزامن الانضمام/الخروج لاحقًا.
// =====================================================
import { Link } from 'react-router-dom';
import { Crown, Info, RefreshCw, UsersRound } from 'lucide-react';
import type { TeamWithMembers } from './teamUtils';
import { unionTeamMemberIds } from './teamUtils';
import { AR, arCount } from '../../lib/arabic';
import { useAuthStore } from '../../store/auth';
import { useAdminAccess } from '../admin/access/api';
import { hasAdminPermission } from '../admin/access/permissions';

function useCanManageTeams(): boolean {
  const user = useAuthStore((state) => state.user);
  const access = useAdminAccess(user?.id ?? null);
  return hasAdminPermission(access.data?.permissions ?? {}, 'members', access.data?.is_owner === true);
}

export function TeamPicker({
  teams,
  selected,
  onChange,
  loading = false,
  error = null,
  onRetry,
  context,
  invalid = false,
  describedBy,
}: {
  teams: TeamWithMembers[];
  selected: number[];
  onChange: (next: number[]) => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** يحدد صياغة ملاحظة المزامنة التلقائية */
  context: 'task' | 'announcement';
  invalid?: boolean;
  describedBy?: string;
}) {
  useLocale();
  const pickerId = useId();
  const labelId = `${pickerId}-label`;
  const canManage = useCanManageTeams();
  const validSelected = selected.filter((id) => teams.some((team) => team.id === id));
  const reach = unionTeamMemberIds(teams, validSelected).length;
  const allSelected = teams.length > 0 && validSelected.length === teams.length;
  const toggle = (id: number) => onChange(validSelected.includes(id) ? validSelected.filter((value) => value !== id) : [...validSelected, id]);

  if (loading) {
    return (
      <div className="grid gap-2 rounded-xl border border-[var(--border)] p-3 sm:grid-cols-2" role="status" aria-busy="true" aria-label={translate("بنحمّل الفرق الداخلية")}>
        {[0, 1, 2, 3].map((row) => <div key={row} className="h-16 animate-pulse rounded-xl bg-[var(--surface-2)]" />)}
      </div>
    );
  }

  if (error) {
    return (
      <div className="grid gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm dark:border-red-900 dark:bg-red-950/40" role="alert">
        <p className="font-bold text-red-900 dark:text-red-100">{error}</p>
        {onRetry && (
          <button type="button" onClick={onRetry} className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-red-300 px-3 text-xs font-bold text-red-900 hover:bg-red-100 dark:border-red-800 dark:text-red-100 dark:hover:bg-red-900/40">
            <RefreshCw size={14} aria-hidden="true" />{translate("جرّب تاني")}</button>
        )}
      </div>
    );
  }

  if (teams.length === 0) {
    return (
      <div className="grid justify-items-center gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-5 text-center">
        <span className="grid size-11 place-items-center rounded-full bg-[var(--primary-soft)] text-primary dark:text-link" aria-hidden="true"><UsersRound size={20} /></span>
        <p className="text-sm font-black">{translate("لسه مفيش فرق داخلية")}</p>
        <p className="max-w-sm text-xs leading-5 text-[var(--text-muted)]">
          {canManage ? translate("اعمل فريق زي «تيم الهارد» أو «تيم السوفت» وضيف أعضاءه، وبعدين ارجع هنا واختاره.") : translate("اطلب من مسؤول الأعضاء يعمل الفرق الداخلية الأول.")}
        </p>
        {canManage && (
          <Link to="/admin/teams" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3.5 text-xs font-bold text-white hover:bg-[var(--primary-hover)]">
            <UsersRound size={15} aria-hidden="true" />{translate("روح للفرق الداخلية")}</Link>
        )}
      </div>
    );
  }

  return (
    <fieldset className={`grid min-w-0 gap-2 rounded-xl border bg-[var(--bg)] p-2 sm:p-3 ${invalid ? 'border-[var(--danger)]' : 'border-[var(--border)]'}`} aria-invalid={invalid || undefined} aria-describedby={describedBy}>
      <legend id={labelId} className="px-1 text-sm font-extrabold text-[var(--text)]">{context === 'task' ? translate("فرق المهمة") : translate("فرق الإعلان")}</legend>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span className="text-xs font-bold text-[var(--text-muted)]" aria-live="polite">
          {validSelected.length ? translate("المحدد: {p0} من {p1}", {p0: (validSelected.length), p1: (arCount(teams.length, AR.team))}) : translate("الفرق المتاحة: {p0}", {p0: (teams.length)})}
        </span>
        {teams.length > 1 && (
          <button type="button" onClick={() => onChange(allSelected ? [] : teams.map((team) => team.id))} className="min-h-11 rounded-lg px-2.5 text-xs font-bold text-primary hover:bg-[var(--primary-soft)] dark:text-link">
            {allSelected ? translate("شيل التحديد") : translate("حدد كل الفرق")}
          </button>
        )}
      </div>
      <ul className="grid max-h-72 gap-1.5 overflow-y-auto overscroll-contain sm:grid-cols-2" aria-labelledby={labelId}>
        {teams.map((team) => {
          const checked = validSelected.includes(team.id);
          const count = team.memberIds.length;
          const checkboxId = `${pickerId}-team-${team.id}`;
          return (
            <li key={team.id} className="min-w-0">
              <label htmlFor={checkboxId} className={`flex h-full min-h-14 cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring ${checked ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--primary)]'}`}>
                <input id={checkboxId} type="checkbox" checked={checked} onChange={() => toggle(team.id)} className="mt-0.5 size-[18px] shrink-0 cursor-pointer accent-[var(--primary)]" />
                <span className="grid min-w-0 flex-1 gap-0.5 leading-5">
                  <span className="break-words text-sm font-black [overflow-wrap:anywhere]" dir="auto">{team.name}</span>
                  <span className={`text-xs ${count === 0 ? 'font-bold text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'}`}>{count === 0 ? translate("لسه مفيهوش أعضاء") : arCount(count, AR.member)}</span>
                  {team.lead && (
                    <span className="flex min-w-0 items-center gap-1 text-xs text-[var(--text-muted)]">
                      <Crown size={12} className="shrink-0 text-amber-500" aria-hidden="true" />
                      <span className="truncate" dir="auto">{team.lead.full_name}</span>
                    </span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <p className="flex items-start gap-1.5 rounded-lg bg-[var(--surface-2)] px-2.5 py-2 text-xs leading-5 text-[var(--text-2)]">
        <Info size={14} className="mt-0.5 shrink-0 text-primary dark:text-link" aria-hidden="true" />
        <span>
          {validSelected.length > 0 && <strong className="font-black">{reach ? translate("هيوصل لـ {p0}", {p0: (arCount(reach, AR.memberGen))}) : translate("الفرق دي لسه فاضية")}{reach ? translate(" (اللي في أكتر من فريق بيتحسب مرة واحدة). ") : '. '}</strong>}
          {context === 'task'
            ? translate("أي حد ينضم للفريق بعدين هتوصله المهمة تلقائيًا طول ما موعدها ما خلصش، واللي يخرج قبل ما يبدأ بتتشال منه.")
            : translate("أي حد ينضم للفريق بعدين هيوصله الإعلان تلقائيًا طول ما هو ساري.")}
        </span>
      </p>
    </fieldset>
  );
}

import { translate, useLocale } from '../../i18n';
import { useState } from 'react';
import { Laptop, MapPin, Bell, BellRing, Download, CheckCircle2, Gift, Crown, UsersRound, ReceiptText, ShieldOff } from 'lucide-react';
import { useMemberInternalTeams } from '../teams/api';
import type { Member } from '../../types/db';
import { usePWA } from '../../hooks/usePWA';
import { formatSigned } from '../../lib/arabic';
import { formatDate } from '../../lib/dateUtils';
import { MemberBadgesRibbon } from '../badges/BadgesShowcase';
import type { MemberBadgeItem } from '../badges/api';
import type { MemberLeaveRequest } from '../leaves/api';

export function MemberHero({
  member,
  onToggleField,
  isUpdating,
  totalBonus,
  bonusInfinite = false,
  bonusLoading = false,
  bonusStateLoading = false,
  bonusStateError = false,
  badges = [],
  activeLeave = null,
  onOpenBonusStatement,
}: {
  member: Member;
  onToggleField: () => void;
  isUpdating: boolean;
  totalBonus?: number | null;
  bonusInfinite?: boolean;
  bonusLoading?: boolean;
  bonusStateLoading?: boolean;
  bonusStateError?: boolean;
  badges?: MemberBadgeItem[];
  activeLeave?: MemberLeaveRequest | null;
  onOpenBonusStatement?: () => void;
}) {
  useLocale();
  const [isSubscribing, setIsSubscribing] = useState(false);
  const { isInstallable, installPWA, isSubscribed, subscribeToPush, sendTestNotification } = usePWA({
    memberId: member.id,
    memberEmail: member.email,
  });
  const teamsQuery = useMemberInternalTeams(member.id);
  const myTeams = teamsQuery.isSuccess ? teamsQuery.data : [];

  return (
    <section
      className="card-glow lift grid gap-5 rounded-2xl border border-border bg-card/85 p-4 shadow-sm backdrop-blur-md dark:border-primary/20 sm:p-6"
      aria-labelledby="member-name"
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="flex min-w-0 items-start gap-4">
          <span className="violet-field grid size-14 shrink-0 place-items-center rounded-2xl text-xl font-black text-white shadow-brand">
            {member.full_name.charAt(0)}
          </span>
          <div className="min-w-0">
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <h1 id="member-name" className="min-w-0 break-words text-xl font-extrabold tracking-tight text-foreground sm:text-2xl">
                {member.full_name}
              </h1>
              {activeLeave && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/70 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:border-emerald-700/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <ShieldOff size={12} aria-hidden="true" />
                  {translate("في إجازة حتى {p0}", { p0: formatDate(activeLeave.end_date) })}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm leading-6 text-[var(--text-2)]">
              {member.bio || translate('عضو شاطر ومبدع في الفريق')}
            </p>
            <p className="mt-1 break-all font-mono text-xs text-muted-foreground" dir="ltr">
              {member.email}
            </p>
            {myTeams.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={translate("فرقك الداخلية")}>
                {myTeams.map((team) => (
                  <li
                    key={team.team_id}
                    title={
                      team.is_lead
                        ? translate("إنت مسؤول {p0} · {p1} عضو", {p0: (team.name), p1: (team.member_count)})
                        : translate("{p0}{p1} · {p2} عضو", {p0: (team.name), p1: (team.lead_name ? ` · المسؤول: ${team.lead_name}` : ''), p2: (team.member_count)})
                    }
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold ${
                      team.is_lead
                        ? 'border-amber-300/80 bg-amber-50 text-amber-800 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200'
                        : 'border-primary/25 bg-accent text-primary dark:text-link'
                    }`}
                  >
                    {team.is_lead ? <Crown size={12} aria-hidden="true" /> : <UsersRound size={12} aria-hidden="true" />}
                    {team.name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {isInstallable && (
            <button
              type="button"
              onClick={installPWA}
              className="flex min-h-11 items-center gap-2 rounded-xl border border-primary/25 bg-accent px-3.5 text-xs font-bold text-primary transition-all hover:bg-primary hover:text-white dark:text-link"
            >
              <Download size={14} aria-hidden="true" />{translate(" تثبيت التطبيق")}</button>
          )}

          <button
            type="button"
            onClick={async () => {
              if (isSubscribing) return;
              setIsSubscribing(true);
              try {
                await subscribeToPush();
              } finally {
                setIsSubscribing(false);
              }
            }}
            disabled={isSubscribing}
            aria-busy={isSubscribing || undefined}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-primary/25 bg-accent px-3.5 text-xs font-bold text-primary transition-all hover:bg-primary hover:text-white disabled:cursor-wait disabled:opacity-70 dark:text-link"
          >
            {isSubscribed ? <CheckCircle2 size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
            {isSubscribing ? translate("بنجهّز الإشعارات...") : isSubscribed ? translate("الإشعارات شغالة") : translate("شغّل الإشعارات")}
          </button>

          <button
            type="button"
            onClick={() => {
              void sendTestNotification();
            }}
            className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-background/80 px-3.5 text-xs font-bold text-[var(--text-2)] transition-all hover:border-primary/35 hover:bg-accent hover:text-foreground"
          >
            <BellRing size={14} aria-hidden="true" />
            <span>{translate("جرّب الإشعار")}</span>
          </button>
        </div>
      </div>
      <div className="grid gap-2.5 border-t border-border pt-4 sm:grid-cols-3">
        <button
          type="button"
          onClick={onOpenBonusStatement}
          disabled={!onOpenBonusStatement}
          title={translate("الرصيد الحالي بعد أي خصومات — افتح كشف الحساب لمعرفة الرصيد التراكمي والحركات")}
          className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-amber-300/70 bg-amber-50/90 px-3.5 text-start text-sm transition-colors hover:border-amber-500 dark:border-amber-800/60 dark:bg-amber-950/30 disabled:cursor-default"
        >
          <span className="flex flex-col">
            <span className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-200">
              <Gift size={18} aria-hidden="true" />{translate("رصيد البونص")}
            </span>
            {onOpenBonusStatement && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                <ReceiptText size={11} aria-hidden="true" />
                {translate("اضغط لكشف الحساب")}
              </span>
            )}
          </span>
          {bonusLoading || bonusStateLoading ? (
            <span
              className="h-5 w-10 animate-pulse rounded bg-amber-200/60 dark:bg-amber-900/60"
              aria-label={translate("بنحمّل الرصيد")}
            />
          ) : (
            <strong className="font-mono text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-100">
              {bonusStateError ? '—' : bonusInfinite ? '∞' : typeof totalBonus === 'number' ? formatSigned(totalBonus) : '—'}
            </strong>
          )}
        </button>
        <ReadinessInfo icon={<Laptop size={18} />} label={translate("الجهاز المتاح")} value={member.device || translate('مش متحدد')} />
        <button
          type="button"
          onClick={onToggleField}
          disabled={isUpdating}
          aria-pressed={member.can_go_alexandria}
          className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-background/80 px-3.5 text-start text-sm font-bold transition-colors hover:border-primary/40 disabled:opacity-60"
        >
          <span className="flex items-center gap-2 text-muted-foreground">
            <MapPin size={18} className="text-primary dark:text-link" aria-hidden="true" />{translate("جاهزية النزول")}</span>
          <span className={member.can_go_alexandria ? 'text-emerald-700 dark:text-emerald-300' : 'text-foreground'}>
            {member.can_go_alexandria ? translate("جاهز") : translate("مش جاهز")}
          </span>
        </button>
      </div>

      <MemberBadgesRibbon badges={badges} />
    </section>
  );
}

function ReadinessInfo({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  useLocale();
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-border bg-background/80 px-3.5 text-sm">
      <span className="flex items-center gap-2 text-muted-foreground">
        <span className="text-primary dark:text-link">{icon}</span>
        {translate(label)}
      </span>
      <strong className="font-bold text-foreground">{value}</strong>
    </div>
  );
}

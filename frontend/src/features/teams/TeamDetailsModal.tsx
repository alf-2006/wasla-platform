import { translate, translatePlural, useLocale } from '../../i18n';
import { Crown, Mail, Pencil, Trash2, UserX, UsersRound } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import type { TeamWithMembers } from './teamUtils';

/**
 * عرض تفاصيل الفريق للقراءة فقط: كل الأعضاء (مش أول 8 بس)، المسؤول، والوصف،
 * مع أزرار التعديل/المسح — من غير ما المستخدم يفتح نموذج التعديل لمجرد المعاينة.
 */
export function TeamDetailsModal({
  team,
  onClose,
  onEdit,
  onDelete,
}: {
  team: TeamWithMembers | null;
  onClose: () => void;
  onEdit: (team: TeamWithMembers) => void;
  onDelete: (team: TeamWithMembers) => void;
}) {
  useLocale();
  if (!team) return null;
  const leadCount = team.lead ? 1 : 0;
  return (
    <Modal
      isOpen={Boolean(team)}
      onClose={onClose}
      title={translate("تفاصيل الفريق: {p0}", { p0: team.name })}
      icon={<UsersRound size={20} />}
      maxWidth="2xl"
      footer={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button
            variant="secondary"
            onClick={() => { onClose(); onDelete(team); }}
            icon={<Trash2 size={16} aria-hidden="true" />}
            fullOnMobile
            className="border-red-200 text-[var(--danger)] hover:border-red-300 hover:bg-red-50 dark:border-red-900/30 dark:hover:bg-red-950/30"
          >{translate("مسح الفريق")}</Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="secondary" onClick={onClose} fullOnMobile>{translate("إغلاق")}</Button>
            <Button onClick={() => { onClose(); onEdit(team); }} icon={<Pencil size={16} aria-hidden="true" />} fullOnMobile>{translate("تعديل الفريق")}</Button>
          </div>
        </div>
      )}
    >
      <div className="grid gap-4">
        {team.description && <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm leading-6 text-[var(--text-2)]">{team.description}</p>}

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="text-xs font-bold text-[var(--text-muted)]">{translate("عدد الأعضاء")}</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text)]">{team.members.length}</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="text-xs font-bold text-[var(--text-muted)]">{translate("عدد المسؤولين")}</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[var(--text)]">{leadCount}</p>
          </div>
        </div>

        <div className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm ${team.lead ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200' : 'border-dashed border-[var(--border)] text-[var(--text-muted)]'}`}>
          {team.lead ? <Crown size={16} aria-hidden="true" className="shrink-0" /> : <UserX size={16} aria-hidden="true" className="shrink-0" />}
          <span className="min-w-0 break-words font-bold">{team.lead ? translate("المسؤول: {p0}", { p0: team.lead.full_name }) : translate("من غير مسؤول")}</span>
        </div>

        <section aria-labelledby="team-details-members-title" className="grid gap-2">
          <h3 id="team-details-members-title" className="text-sm font-black text-[var(--text)]">
            {translatePlural(team.members.length, {
              ar: { zero: 'مفيش أعضاء في الفريق', one: 'عضو واحد', two: 'عضوان', few: '{count} أعضاء', many: '{count} عضواً', other: '{count} عضو' },
              en: { zero: 'No members', one: '{count} member', other: '{count} members' },
            })}
          </h3>
          {team.members.length ? (
            <ul className="grid gap-1.5">
              {team.members.map((member) => (
                <li key={member.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--primary-soft)] text-xs font-black text-primary dark:text-link" aria-hidden="true">{member.full_name.trim().charAt(0)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-[var(--text)]">{member.full_name}</span>
                    <span className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]"><Mail size={11} aria-hidden="true" /><span className="truncate" dir="ltr"><bdi>{member.email}</bdi></span></span>
                  </span>
                  {member.id === team.lead_member_id && <Crown size={14} className="shrink-0 text-amber-500" aria-label={translate("المسؤول")} />}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">{translate("الفريق لسه فاضي. دوس تعديل وضيف أعضاء.")}</p>
          )}
        </section>
      </div>
    </Modal>
  );
}

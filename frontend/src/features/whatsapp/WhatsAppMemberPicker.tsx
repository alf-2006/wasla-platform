import { translate, translatePlural, useLocale } from '../../i18n';
import type { Member } from '../../types/db';

interface WhatsAppMemberPickerProps {
  eligible: Member[];
  memberIds: number[];
  loading: boolean;
  error?: string;
  onToggle: (id: number) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
}

export function WhatsAppMemberPicker({
  eligible,
  memberIds,
  loading,
  error,
  onToggle,
  onSelectAll,
  onDeselectAll,
}: WhatsAppMemberPickerProps) {
  useLocale();
  const recipientsLabel = translatePlural(memberIds.length, {
    ar: {
      zero: 'اختار الأعضاء عشان تبعت لهم',
      one: 'عضو واحد محدد للبعت',
      two: 'عضوان محددان للبعت',
      few: '{count} أعضاء محددين للبعت',
      many: '{count} عضوًا محددًا للبعت',
      other: '{count} عضو محدد للبعت',
    },
    en: { zero: 'Select members to send to', one: '1 member selected', other: '{count} members selected' },
  });
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[var(--text)]" aria-live="polite">{recipientsLabel}</h3>
        {eligible.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <button
              type="button"
              className="min-h-11 text-xs font-bold text-[var(--primary-text)] hover:underline"
              onClick={onSelectAll}
            >{translate("تحديد الكل")}</button>
            <button
              type="button"
              className="min-h-11 text-xs text-[var(--text-muted)] hover:underline"
              onClick={onDeselectAll}
            >{translate("إلغاء التحديد")}</button>
          </div>
        )}
      </div>

      {loading ? (
        <p role="status" className="text-sm text-[var(--text-muted)]">{translate("بنحمّل الأعضاء...")}</p>
      ) : error ? (
        <p role="alert" className="text-sm leading-6 text-[var(--danger)]">
          {error}
        </p>
      ) : !eligible.length ? (
        <p className="text-sm leading-6 text-[var(--text-muted)]">{translate("مفيش عضو مكلف عنده رقم تليفون صالح.")}</p>
      ) : (
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {eligible.map((member) => {
            const selected = memberIds.includes(member.id);
            return (
              <button
                type="button"
                key={member.id}
                aria-pressed={selected}
                className={`flex min-h-12 min-w-0 items-center gap-3 rounded-xl border p-3 text-start transition-colors ${
                  selected
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)]'
                    : 'border-[var(--border)] hover:bg-[var(--surface-2)]'
                }`}
                onClick={() => onToggle(member.id)}
              >
                <span className="min-w-0 flex-1">
                  <b className="block break-words text-sm leading-6">{member.full_name}</b>
                  <small dir="ltr" className="block text-start text-[var(--text-muted)]">
                    {member.phone}
                  </small>
                </span>
                <span className="shrink-0 text-xs font-bold text-[var(--text-muted)]">
                  {selected ? translate("محدد") : translate("اختيار")}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

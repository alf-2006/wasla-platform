import { Award, BookOpen, CalendarOff, CheckSquare, ClipboardCheck, Crown, Home, Layers, MoreHorizontal, UserRound, Vote, Bell } from 'lucide-react';
import { useState } from 'react';
import { Drawer } from '../../../components/ui/Drawer';
import { useLocale } from '../../../i18n';

export type PortalSection = 'TODAY' | 'ALL' | 'TASKS' | 'EVALUATIONS' | 'ANNOUNCEMENTS' | 'POLLS' | 'RESOURCES' | 'LEAVES' | 'CERTIFICATES' | 'TEAM_LEAD';

interface PortalBottomNavProps {
  /** القسم النشط، أو 'PROFILE' عند فتح صفحة الملف الشخصي. */
  activeSection: PortalSection | 'PROFILE';
  isTeamLead: boolean;
  onSelect: (section: PortalSection) => void;
  onProfile: () => void;
}

export function PortalBottomNav({ activeSection, isTeamLead, onSelect, onProfile }: PortalBottomNavProps) {
  const { t } = useLocale();
  const [moreOpen, setMoreOpen] = useState(false);
  const primaryItems: Array<{ id: PortalSection | 'PROFILE' | 'MORE'; label: string; icon: typeof Home }> = [
    { id: 'TODAY', label: 'النهارده', icon: Home },
    { id: 'TASKS', label: 'مهامي', icon: CheckSquare },
    // ليبل قصير مخصوص للبار السفلي عشان «Announcements» متتقصّش على الموبايل
    { id: 'ANNOUNCEMENTS', label: 'إعلانات', icon: Bell },
    { id: 'PROFILE', label: 'حسابي', icon: UserRound },
    { id: 'MORE', label: 'المزيد', icon: MoreHorizontal },
  ];
  const moreItems: Array<{ id: PortalSection; label: string; icon: typeof Home }> = [
    { id: 'EVALUATIONS', label: 'التقييمات', icon: ClipboardCheck },
    { id: 'POLLS', label: 'التصويتات', icon: Vote },
    { id: 'RESOURCES', label: 'الموارد', icon: BookOpen },
    { id: 'LEAVES', label: 'الإجازات', icon: CalendarOff },
    { id: 'CERTIFICATES', label: 'شهاداتي', icon: Award },
    ...(isTeamLead ? [{ id: 'TEAM_LEAD' as PortalSection, label: 'قيادة الفريق', icon: Crown }] : []),
    { id: 'ALL', label: 'كل الأقسام', icon: Layers },
  ];
  return (
    <>
      <nav
        aria-label={t('تنقّل بوابة العضو')}
        className="fixed inset-x-0 bottom-0 z-[var(--z-bottom-nav)] border-t border-border bg-card/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-8px_24px_-18px_var(--shadow-ink)] backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {primaryItems.map(({ id, label, icon: Icon }) => {
            const selected = id === 'PROFILE' ? activeSection === 'PROFILE' : id === 'MORE' ? moreOpen : activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  if (id === 'PROFILE') { onProfile(); return; }
                  if (id === 'MORE') { setMoreOpen(true); return; }
                  onSelect(id);
                }}
                className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-bold transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring ${selected ? 'bg-accent text-primary dark:text-link' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
                aria-current={selected ? 'page' : undefined}
                aria-label={t(label)}
              >
                <Icon size={18} aria-hidden="true" />
                <span className="max-w-full truncate">{t(label)}</span>
              </button>
            );
          })}
        </div>
      </nav>
      <Drawer
        isOpen={moreOpen}
        onClose={() => setMoreOpen(false)}
        side="bottom"
        title={t('المزيد')}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {moreItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => { setMoreOpen(false); onSelect(id); }}
              className={`flex min-h-12 items-center gap-3 rounded-xl border px-4 text-start text-sm font-bold transition hover:border-primary/40 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring ${activeSection === id ? 'border-primary/35 bg-accent text-primary dark:text-link' : 'border-border bg-background/50'}`}
              aria-current={activeSection === id ? 'page' : undefined}
            >
              <Icon size={18} aria-hidden="true" />
              {t(label)}
            </button>
          ))}
        </div>
      </Drawer>
    </>
  );
}

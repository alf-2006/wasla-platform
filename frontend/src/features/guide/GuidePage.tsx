import { translate, localeDirection, useLocale } from '../../i18n';
import { useEffect, useMemo, useState } from 'react';
import {
  BadgeHelp,
  BookOpenText,
  Bot,
  ChevronDown,
  ClipboardCheck,
  CodeXml,
  ExternalLink,
  FileText,
  HeartHandshake,
  LayoutDashboard,
  LifeBuoy,
  LockKeyhole,
  Megaphone,
  MessageCircle,
  Palette,
  PanelTop,
  Search,
  SearchX,
  ShieldCheck,
  Smartphone,
  Sparkles,
  StickyNote,
  Trophy,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAdminAccess } from '../admin/access/api';
import { useAuthStore } from '../../store/auth';
import { usePlatform } from '../platform/store';
import {
  audienceLabel,
  buildGuideFaq,
  buildGuideSections,
  canOpenGuideSection,
  filterGuideFaq,
  filterGuideSections,
  WASLA_CREDIT,
  type GuideIconId,
  type GuideSection,
} from './guideContent';
import waslaMark from './wasla-tech-mark.png';

const ICONS: Record<GuideIconId, LucideIcon> = {
  start: Sparkles,
  dashboard: LayoutDashboard,
  members: Users,
  tasks: ClipboardCheck,
  evaluations: BadgeHelp,
  ranking: Trophy,
  notes: StickyNote,
  announcements: Megaphone,
  whatsapp: MessageCircle,
  assistant: Bot,
  admins: ShieldCheck,
  settings: Palette,
  portal: PanelTop,
  apps: Smartphone,
  security: LockKeyhole,
};

function GuideSectionCard({
  section,
  canOpen,
}: {
  section: GuideSection;
  canOpen: boolean;
}) {
  useLocale();
  const Icon = ICONS[section.icon];
  return (
    <Card id={`guide-${section.id}`} className="scroll-mt-24 grid gap-5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-primary/20 bg-accent text-accent-foreground" aria-hidden="true">
          <Icon size={21} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-extrabold text-foreground sm:text-lg">{section.title}</h3>
            <Badge variant={section.audience.kind === 'owner' ? 'warning' : 'neutral'} size="sm">
              {audienceLabel(section.audience)}
            </Badge>
          </div>
          <p className="mt-1 text-sm leading-7 text-muted-foreground">{section.summary}</p>
        </div>
      </div>

      {section.points && section.points.length > 0 && (
        <div className="grid gap-3">
          {section.pointsTitle && <h4 className="text-sm font-extrabold text-foreground">{section.pointsTitle}</h4>}
          <dl className="grid gap-3 sm:grid-cols-2">
            {section.points.map((point) => (
              <div key={point.term} className="grid content-start gap-1 rounded-xl border border-border bg-sunken/55 p-4">
                <dt className="text-sm font-extrabold text-foreground">{point.term}</dt>
                <dd className="m-0 text-sm leading-6 text-muted-foreground">{point.detail}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {section.steps && section.steps.length > 0 && (
        <div className="grid gap-3">
          {section.stepsTitle && <h4 className="text-sm font-extrabold text-foreground">{section.stepsTitle}</h4>}
          <ol className="grid gap-2.5">
            {section.steps.map((step, index) => (
              <li key={step} className="flex items-start gap-3 text-sm leading-6 text-muted-foreground">
                <span className="grid size-6 shrink-0 place-items-center rounded-full border border-primary/20 bg-accent text-[11px] font-extrabold text-accent-foreground" aria-hidden="true">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {section.tips && section.tips.length > 0 && (
        <div className="grid gap-2 rounded-xl border border-[var(--attention-soft)] bg-[var(--attention-soft)]/45 p-4">
          <h4 className="flex items-center gap-2 text-sm font-extrabold text-[var(--attention-soft-foreground)]"><Sparkles size={16} aria-hidden="true" />{translate("خليك عارف")}</h4>
          <ul className="m-0 grid list-disc gap-1.5 pe-5 text-sm leading-6 text-[var(--attention-soft-foreground)]">
            {section.tips.map((tip) => <li key={tip}>{tip}</li>)}
          </ul>
        </div>
      )}

      {section.route && section.routeLabel && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {canOpen ? (
            <Link to={section.route} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card/85 px-4 py-2.5 text-sm font-bold text-foreground shadow-xs transition-colors hover:border-primary/45 hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              <ExternalLink size={16} aria-hidden="true" />{translate("افتح")}{" "}{section.routeLabel}
            </Link>
          ) : section.audience.kind === 'owner' ? (
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground"><LockKeyhole size={15} aria-hidden="true" />{translate("رابط القسم للمالك فقط")}</span>
          ) : section.audience.kind === 'permission' ? (
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground"><LockKeyhole size={15} aria-hidden="true" />{translate("القسم محتاج صلاحية من المالك")}</span>
          ) : null}
        </div>
      )}
    </Card>
  );
}

function GuideToc({ sections, showFaq }: { sections: GuideSection[]; showFaq: boolean }) {
  const { t } = useLocale();
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  const [open, setOpen] = useState(isDesktop);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => { setIsDesktop(media.matches); if (media.matches) setOpen(true); };
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return (
    <Card className="grid gap-3 border-primary/20 bg-accent/35 lg:sticky lg:top-6" role="navigation" aria-labelledby="guide-toc-heading">
      {/* على الموبايل يُطوى الفهرس حتى لا يلتهم أول شاشة قبل أول قسم، ويُفتح افتراضيًا على الديسكتوب */}
      <details open={open || isDesktop} onToggle={(event) => setOpen(event.currentTarget.open)} className="group grid gap-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 marker:content-none focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden lg:cursor-default">
          <span className="flex items-start gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-primary/20 bg-card text-primary" aria-hidden="true">
              <BookOpenText size={17} />
            </span>
            <span className="min-w-0">
              <h2 id="guide-toc-heading" className="text-sm font-extrabold text-foreground">{t("فهرس الدليل")}</h2>
              <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{t("اختار قسم من الدليل")}</span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-primary lg:hidden">
            {open ? t("اقفل الفهرس") : t("افتح الفهرس")}
            <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180" />
          </span>
        </summary>
      <ol className="grid max-h-64 min-w-0 gap-1 overflow-y-auto pe-1 sm:grid-cols-2 lg:max-h-[calc(100dvh-12rem)] lg:grid-cols-1">
        {sections.map((section, index) => (
          <li key={section.id} className="min-w-0">
            <a
              href={`#guide-${section.id}`}
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-bold text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-full border border-primary/20 bg-card text-[11px] font-extrabold text-primary dark:text-link" aria-hidden="true">{index + 1}</span>
              <span className="min-w-0 truncate">{section.title}</span>
            </a>
          </li>
        ))}
        {showFaq && (
          <li className="min-w-0">
            <a
              href="#guide-faq"
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-bold text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="grid size-6 shrink-0 place-items-center rounded-full border border-primary/20 bg-card text-primary" aria-hidden="true"><LifeBuoy size={13} /></span>
              <span className="min-w-0 truncate">{translate("الأسئلة الشائعة")}</span>
            </a>
          </li>
        )}
      </ol>
      </details>
    </Card>
  );
}

export default function GuidePage() {
  const { locale } = useLocale();
  const [query, setQuery] = useState('');
  const user = useAuthStore((state) => state.user);
  const adminAccess = useAdminAccess(user?.id ?? null);
  const platform = usePlatform();
  const sections = useMemo(() => buildGuideSections(platform), [platform, locale]);
  const faq = useMemo(() => buildGuideFaq(platform), [platform, locale]);
  const viewer = {
    isOwner: adminAccess.data?.is_owner === true,
    permissions: adminAccess.data?.permissions,
  };
  const filteredSections = useMemo(() => filterGuideSections(sections, query), [sections, query]);
  const filteredFaq = useMemo(() => filterGuideFaq(faq, query), [faq, query]);
  const hasQuery = query.trim().length > 0;
  const hasResults = filteredSections.length > 0 || filteredFaq.length > 0;
  const tocSections = hasQuery ? filteredSections : sections;

  return (
    <div className="grid gap-6 pb-24" dir={localeDirection()}>
      <PageHeader
        icon={<BookOpenText size={24} />}
        title={translate("الدليل")}
        description={translate("شرح عملي لأقسام المنصة وطريقة تشغيلها، من إضافة الفريق لحد متابعة المهام والتواصل.")}
      />

      <Card className="grid gap-4 border-primary/20 bg-accent/55">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/20 bg-card text-primary" aria-hidden="true"><Search size={19} /></span>
          <div className="min-w-0 flex-1">
            <label htmlFor="guide-search" className="block text-sm font-extrabold text-foreground">{translate("بتدور على إيه؟")}</label>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{translate("اكتب اسم قسم أو سؤال — مثال: رابط تسجيل، بونص، واتساب، أو صلاحيات.")}</p>
            <div className="relative mt-3">
              <Search size={17} aria-hidden="true" className="pointer-events-none absolute inset-inline-start-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                id="guide-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={translate("ابحث في الدليل والأسئلة الشائعة...")}
                className="min-h-12 w-full rounded-xl border border-border bg-card py-3 pe-12 ps-10 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-search-cancel-button]:appearance-none"
                aria-describedby="guide-search-help"
              />
              {hasQuery && (
                <button type="button" onClick={() => setQuery('')} aria-label={translate("امسح البحث")} className="absolute inset-inline-end-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
            <p id="guide-search-help" className="sr-only" aria-live="polite">{hasQuery ? translate("نتائج البحث: {p0}", {p0: (filteredSections.length + filteredFaq.length)}) : translate("البحث في محتوى الدليل والأسئلة الشائعة")}</p>
          </div>
        </div>
      </Card>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <div className="grid min-w-0 gap-6">
          {!hasResults && (
            <Card className="grid justify-items-center gap-3 py-12 text-center" role="status">
              <SearchX size={30} aria-hidden="true" className="text-muted-foreground" />
              <h2 className="text-lg font-extrabold text-foreground">{translate("ملقيناش نتيجة")}</h2>
              <p className="max-w-md text-sm leading-6 text-muted-foreground">{translate("جرّب كلمة أبسط أو دور في قسم تاني.")}</p>
              <Button type="button" variant="secondary" onClick={() => setQuery('')}>{translate("امسح البحث")}</Button>
            </Card>
          )}

          {filteredSections.length > 0 && (
            <section className="grid gap-4" aria-labelledby="guide-sections-heading">
              <div className="flex items-center justify-between gap-3">
                <h2 id="guide-sections-heading" className="text-lg font-extrabold text-foreground">{translate("أقسام الدليل")}</h2>
                <Badge variant="neutral">{filteredSections.length}{" "}{translate("قسم")}</Badge>
              </div>
              <div className="grid gap-4">
                {filteredSections.map((section) => (
                  <GuideSectionCard key={section.id} section={section} canOpen={canOpenGuideSection(section, viewer)} />
                ))}
              </div>
            </section>
          )}

          {filteredFaq.length > 0 && (
            <section id="guide-faq" className="grid scroll-mt-24 gap-4" aria-labelledby="guide-faq-heading">
              <div className="flex items-center justify-between gap-3">
                <h2 id="guide-faq-heading" className="flex items-center gap-2 text-lg font-extrabold text-foreground"><LifeBuoy size={19} aria-hidden="true" />{translate("أسئلة بنسمعها كتير")}</h2>
                <Badge variant="neutral">{filteredFaq.length}{" "}{translate("سؤال")}</Badge>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {filteredFaq.map((item) => (
                  <details key={item.id} className="group rounded-2xl border border-border bg-card/85 p-4 shadow-sm open:border-primary/35 open:bg-accent/35" open={hasQuery}>
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-extrabold text-foreground marker:content-none focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                      <span className="flex items-start gap-2"><BadgeHelp size={17} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />{item.question}</span>
                      <ChevronDown size={16} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180" />
                    </summary>
                    <p className="mb-1 mt-3 border-t border-border pt-3 text-sm leading-7 text-muted-foreground">{item.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="order-first min-w-0 lg:order-last">
          <GuideToc sections={tocSections} showFaq={filteredFaq.length > 0} />
        </aside>
      </div>

      {!hasQuery && (
        <Card className="overflow-hidden border-primary/25 bg-gradient-to-br from-accent/80 via-card/90 to-card">
          <div className="grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-6">
            <span className="grid size-20 place-items-center rounded-2xl border border-primary/20 bg-card/80 p-3 shadow-sm sm:size-24" aria-hidden="true">
              <img src={waslaMark} alt="" width={72} height={72} decoding="async" className="size-full object-contain dark:invert" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="primary">{translate("شكر وتقدير")}</Badge>
                <span className="text-xs font-semibold text-muted-foreground" lang="en">{WASLA_CREDIT.latinName}</span>
              </div>
              <h2 className="mt-2 text-xl font-extrabold text-foreground sm:text-2xl">{translate("صُنع بكل حب بواسطة")}{" "}<span className="whitespace-nowrap">{WASLA_CREDIT.teamName}</span></h2>
              <p className="mt-2 max-w-3xl text-sm leading-7 text-muted-foreground">{translate("شكرًا لفريق وصلة تك على تصميم وتطوير النظام ومشاركته كمشروع مفتوح المصدر بترخيص MIT، عشان كل فريق يقدر يستخدمه ويعدّله على احتياجه. إعادة تخصيص الاسم والشعار والألوان لا تلغي نَسب الفضل لأصحاب المشروع الأصلي.")}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <a href={WASLA_CREDIT.websiteUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-primary bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                  <HeartHandshake size={16} aria-hidden="true" />{translate("موقع فريق وصلة")}<ExternalLink size={14} aria-hidden="true" />
                </a>
                <a href={WASLA_CREDIT.repositoryUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-bold text-foreground transition-colors hover:border-primary/45 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                  <CodeXml size={16} aria-hidden="true" />{translate("الكود المصدري وترخيص MIT")}<ExternalLink size={14} aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </Card>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"><FileText size={16} aria-hidden="true" />{translate("فيه تفاصيل تقنية أكتر في دليل التخصيص على GitHub.")}</p>
        <a href={`${WASLA_CREDIT.repositoryUrl}/blob/main/docs/CUSTOMIZATION.md`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-bold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">{translate("افتح دليل التخصيص")}<ExternalLink size={14} aria-hidden="true" />
        </a>
      </Card>
    </div>
  );
}

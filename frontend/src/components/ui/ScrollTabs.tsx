import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { translate, useLocale } from '../../i18n';

type ScrollTab = { id: string; label: string; icon?: LucideIcon; count?: number; badge?: ReactNode };
export interface ScrollTabsProps {
  tabs: ScrollTab[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  idPrefix?: string;
}

export function tabPanelProps(idPrefix: string, id: string) {
  return { role: 'tabpanel' as const, id: `${idPrefix}-panel-${id}`, 'aria-labelledby': `${idPrefix}-tab-${id}`, tabIndex: 0 };
}

export function ScrollTabs({ tabs, value, onChange, ariaLabel, idPrefix = 'scroll-tabs' }: ScrollTabsProps) {
  const { locale, dir } = useLocale();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [overflow, setOverflow] = useState({ start: false, end: false });

  const updateOverflow = useCallback(() => {
    const element = scrollerRef.current;
    if (!element) return;
    const max = element.scrollWidth - element.clientWidth;
    const offset = Math.max(0, dir === 'rtl' ? -element.scrollLeft : element.scrollLeft);
    setOverflow({ start: offset > 1, end: offset < max - 1 });
  }, [dir]);
  useEffect(() => {
    updateOverflow();
    const element = scrollerRef.current;
    if (!element) return;
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(element);
    window.addEventListener('resize', updateOverflow);
    return () => { observer.disconnect(); window.removeEventListener('resize', updateOverflow); };
  }, [updateOverflow, tabs.length]);

  const revealTab = useCallback((index: number) => {
    const element = scrollerRef.current;
    const tab = tabRefs.current[index];
    if (!element || !tab) return;
    const bounds = element.getBoundingClientRect();
    const target = tab.getBoundingClientRect();
    if (target.left < bounds.left + 12) element.scrollLeft += target.left - bounds.left - 12;
    else if (target.right > bounds.right - 12) element.scrollLeft += target.right - bounds.right + 12;
    updateOverflow();
  }, [updateOverflow]);

  useEffect(() => {
    const index = tabs.findIndex((tab) => tab.id === value);
    if (index >= 0) revealTab(index);
  }, [revealTab, tabs, value]);

  const move = (direction: -1 | 1) => {
    const active = Math.max(0, tabs.findIndex((tab) => tab.id === value));
    const next = (active + direction + tabs.length) % tabs.length;
    const tab = tabs[next];
    if (!tab) return;
    onChange(tab.id);
    tabRefs.current[next]?.focus({ preventScroll: true });
    revealTab(next);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    let direction: -1 | 1 | undefined;
    if (event.key === 'ArrowRight') direction = locale === 'ar' ? -1 : 1;
    if (event.key === 'ArrowLeft') direction = locale === 'ar' ? 1 : -1;
    if (direction !== undefined) { event.preventDefault(); move(direction); return; }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : tabs.length - 1;
      const tab = tabs[next];
      if (tab) { onChange(tab.id); tabRefs.current[next]?.focus({ preventScroll: true }); revealTab(next); }
    }
  };
  const scrollBy = (direction: -1 | 1) => { if (scrollerRef.current) scrollerRef.current.scrollLeft += direction * (scrollerRef.current.clientWidth * 0.7); updateOverflow(); };

  return (
    <div className={`wasla-scroll-tabs ${overflow.start ? 'has-start-fade' : ''} ${overflow.end ? 'has-end-fade' : ''}`}>
      {overflow.start && <button type="button" className="wasla-scroll-hint wasla-scroll-hint-start" aria-label={translate(dir === 'rtl' ? 'مرّر التبويبات لليمين' : 'مرّر التبويبات لليسار')} onClick={() => scrollBy(dir === 'rtl' ? 1 : -1)}><ChevronRight size={18} aria-hidden="true" /></button>}
      <div ref={scrollerRef} className="wasla-scroll-tabs-scroller" role="tablist" aria-label={translate(ariaLabel)} aria-orientation="horizontal" onScroll={updateOverflow}>
        {tabs.map(({ id, label, icon: Icon, count, badge }, index) => {
          const selected = id === value;
          return <button
            key={id}
            ref={(node) => { tabRefs.current[index] = node; }}
            type="button"
            id={`${idPrefix}-tab-${id}`}
            role="tab"
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${id}`}
            tabIndex={selected ? 0 : -1}
            className={`wasla-scroll-tab ${selected ? 'is-active' : ''}`}
            onClick={() => onChange(id)}
            onKeyDown={onKeyDown}
          >
            {Icon && <Icon size={17} aria-hidden="true" />}
            <span>{translate(label)}</span>
            {count !== undefined && <span className="wasla-tab-count" aria-label={String(count)}>{count}</span>}
            {badge}
          </button>;
        })}
      </div>
      {overflow.end && <button type="button" className="wasla-scroll-hint wasla-scroll-hint-end" aria-label={translate(dir === 'rtl' ? 'مرّر التبويبات لليسار' : 'مرّر التبويبات لليمين')} onClick={() => scrollBy(dir === 'rtl' ? -1 : 1)}><ChevronLeft size={18} aria-hidden="true" /></button>}
    </div>
  );
}

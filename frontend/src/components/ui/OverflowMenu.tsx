import { createPortal } from 'react-dom';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { KeyboardEvent, MouseEvent } from 'react';
import { ChevronDown, MoreHorizontal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { translate, useLocale } from '../../i18n';
import { twMerge } from 'tailwind-merge';

export type OverflowMenuItem = {
  id: string;
  label: string;
  icon?: LucideIcon;
  onSelect?: () => void;
  href?: string;
  /** رابط داخلي في التطبيق (بدون إعادة تحميل الصفحة). */
  to?: string;
  destructive?: boolean;
  disabled?: boolean;
  description?: string;
} | {
  type: 'separator';
  id: string;
};

export interface OverflowMenuProps {
  label: string;
  items: OverflowMenuItem[];
  trigger?: 'icon' | 'button';
  buttonLabel?: string;
  icon?: LucideIcon;
  align?: 'start' | 'end';
  size?: 'sm' | 'md';
  variant?: 'ghost' | 'secondary' | 'primary';
}

type Position = { top: number; left: number; minWidth: number; maxHeight: number };

function isActionItem(item: OverflowMenuItem): item is Extract<OverflowMenuItem, { label: string }> {
  return !('type' in item);
}

function firstEnabled(items: OverflowMenuItem[], from = 0, direction = 1) {
  for (let index = from; index >= 0 && index < items.length; index += direction) {
    const item = items[index];
    if (item && isActionItem(item) && !item.disabled) return index;
  }
  return -1;
}

export function OverflowMenu({
  label,
  items,
  trigger = 'icon',
  buttonLabel,
  icon: TriggerIcon = MoreHorizontal,
  align = 'end',
  size = 'md',
  variant = 'ghost',
}: OverflowMenuProps) {
  const { dir } = useLocale();
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | HTMLAnchorElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [position, setPosition] = useState<Position | null>(null);

  const translatedLabel = translate(label);
  const translatedButtonLabel = translate(buttonLabel ?? label);
  const actionIndexes = items.reduce<number[]>((indexes, item, index) => {
    if (isActionItem(item) && !item.disabled) indexes.push(index);
    return indexes;
  }, []);

  const updatePosition = useCallback(() => {
    const triggerRect = buttonRef.current?.getBoundingClientRect();
    if (!triggerRect) return;
    const menuWidth = Math.max(208, Math.min(320, menuRef.current?.offsetWidth ?? 240));
    const viewportPadding = 8;
    const availableBelow = window.innerHeight - triggerRect.bottom - viewportPadding;
    const availableAbove = triggerRect.top - viewportPadding;
    const estimatedHeight = Math.min(Math.max(items.length * 52 + 12, 64), 360);
    const openAbove = availableBelow < Math.min(estimatedHeight, 220) && availableAbove > availableBelow;
    let left = align === 'start' ? triggerRect.left : triggerRect.right - menuWidth;
    if (dir === 'rtl') left = align === 'start' ? triggerRect.right - menuWidth : triggerRect.left;
    left = Math.max(viewportPadding, Math.min(left, window.innerWidth - menuWidth - viewportPadding));
    const top = openAbove
      ? Math.max(viewportPadding, triggerRect.top - Math.min(estimatedHeight, availableAbove) - 4)
      : Math.min(window.innerHeight - viewportPadding - Math.min(estimatedHeight, availableBelow), triggerRect.bottom + 4);
    setPosition({ top, left, minWidth: triggerRect.width, maxHeight: Math.max(120, Math.min(360, openAbove ? availableAbove : availableBelow)) });
  }, [align, dir, items.length]);

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    setPosition(null);
    if (returnFocus) window.requestAnimationFrame(() => buttonRef.current?.focus());
  }, []);

  const openMenu = useCallback(() => {
    if (open) {
      close();
      return;
    }
    setOpen(true);
    setActiveIndex(firstEnabled(items));
  }, [close, items, open]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) close(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      // الخروج بـ Tab من داخل القائمة يقفلها بدون سرقة التركيز
      if (event.key === 'Tab' && menuRef.current?.contains(document.activeElement)) {
        close(false);
      }
    };
    const onScroll = () => updatePosition();
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScroll);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScroll);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [close, open, updatePosition]);

  // التركيز بعد حساب الموضع فقط: قبل ذلك لا تكون القائمة مُركّبة فلا يوجد عنصر نركّزه.
  useLayoutEffect(() => {
    if (!open || !position || activeIndex < 0) return;
    const frame = window.requestAnimationFrame(() => itemRefs.current[activeIndex]?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [activeIndex, open, position]);

  const selectItem = (item: Extract<OverflowMenuItem, { label: string }>) => {
    if (item.disabled) return;
    close(false);
    item.onSelect?.();
  };

  const handleItemKeyDown = (event: KeyboardEvent<HTMLButtonElement | HTMLAnchorElement>, index: number) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const next = firstEnabled(items, index + direction, direction) === -1
        ? firstEnabled(items, direction === 1 ? 0 : items.length - 1, direction)
        : firstEnabled(items, index + direction, direction);
      if (next >= 0) setActiveIndex(next);
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      setActiveIndex(event.key === 'Home' ? actionIndexes[0] ?? -1 : actionIndexes.at(-1) ?? -1);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const item = items[index];
      if (item && isActionItem(item)) selectItem(item);
      return;
    }
    if (event.key.length === 1 && event.key.trim()) {
      const query = event.key.toLocaleLowerCase();
      const next = actionIndexes.find((candidate) => {
        const item = items[candidate];
        return item && isActionItem(item) && translate(item.label).toLocaleLowerCase().startsWith(query);
      });
      if (next !== undefined) setActiveIndex(next);
    }
  };

  const triggerClass = twMerge(
    'inline-flex min-h-[var(--touch)] items-center justify-center gap-2 rounded-xl border font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
    trigger === 'icon' ? 'size-11 shrink-0 p-0' : size === 'sm' ? 'px-3 text-xs' : 'px-4 text-sm',
    variant === 'primary' && 'border-transparent bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover',
    variant === 'secondary' && 'border-border bg-card text-foreground shadow-xs hover:border-primary/45 hover:bg-accent',
    variant === 'ghost' && 'border-transparent bg-transparent text-primary hover:bg-accent dark:text-link',
  );

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={triggerClass}
        aria-label={trigger === 'icon' ? translatedLabel : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={openMenu}
        onKeyDown={(event) => {
          // فتح القائمة من لوحة المفاتيح ونقل التركيز لأول/آخر عنصر مباشرة
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          if (!open) setOpen(true);
          const direction = event.key === 'ArrowDown' ? 1 : -1;
          const next = firstEnabled(items, direction === 1 ? 0 : items.length - 1, direction);
          if (next >= 0) setActiveIndex(next);
        }}
      >
        {trigger === 'icon' ? <TriggerIcon size={19} aria-hidden="true" /> : <><span>{translatedButtonLabel}</span><ChevronDown size={16} aria-hidden="true" /></>}
      </button>
      {open && position && typeof document !== 'undefined' && createPortal(
        <aside className="wasla-overflow-portal" aria-label={translatedLabel}>
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={translatedLabel}
          className="wasla-overflow-menu"
          style={{ top: position.top, left: position.left, minWidth: Math.max(position.minWidth, 208), maxHeight: position.maxHeight }}
        >
          {items.map((item, index) => {
            if ('type' in item) return <div key={item.id} role="separator" className="wasla-menu-separator" />;
            const Icon = item.icon;
            const itemLabel = translate(item.label);
            const content = <><span className="wasla-menu-item-icon">{Icon ? <Icon size={17} aria-hidden="true" /> : null}</span><span className="min-w-0 flex-1 text-start"><span className="block truncate">{itemLabel}</span>{item.description && <span className="block truncate text-xs font-medium text-muted-foreground">{translate(item.description)}</span>}</span></>;
            const common = {
              ref: (node: HTMLButtonElement | HTMLAnchorElement | null) => { itemRefs.current[index] = node; },
              role: 'menuitem' as const,
              tabIndex: activeIndex === index ? 0 : -1,
              'aria-disabled': item.disabled || undefined,
              className: twMerge('wasla-menu-item', item.destructive && 'wasla-menu-item-danger', item.disabled && 'wasla-menu-item-disabled'),
              onKeyDown: (event: KeyboardEvent<HTMLButtonElement | HTMLAnchorElement>) => handleItemKeyDown(event, index),
              onClick: (event: MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => {
                event.stopPropagation();
                if (item.disabled) { event.preventDefault(); return; }
                selectItem(item);
              },
            };
            if (item.to && !item.disabled) return <Link key={item.id} {...common} to={item.to}>{content}</Link>;
            return item.href && !item.disabled
              ? <a key={item.id} {...common} href={item.href} target="_blank" rel="noopener noreferrer">{content}</a>
              : <button key={item.id} {...common} type="button" disabled={item.disabled}>{content}</button>;
          })}
        </div>
        </aside>,
        document.body,
      )}
    </>
  );
}

import { cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactElement, ReactNode } from 'react';
import { Info } from 'lucide-react';
import { useLocale } from '../../i18n';
import { twMerge } from 'tailwind-merge';

export interface TooltipProps {
  content: ReactNode;
  side?: 'top' | 'bottom';
  children: ReactElement;
}

type TooltipPosition = { top: number; left: number; width: number };

export function Tooltip({ content, side = 'top', children }: TooltipProps) {
  const tooltipId = useId();
  const childRef = useRef<HTMLElement | null>(null);
  const timeoutRef = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<TooltipPosition | null>(null);
  const translatedContent = content;

  const updatePosition = useCallback(() => {
    const rect = childRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(260, Math.max(140, window.innerWidth - 24));
    const left = Math.max(12, Math.min((rect.left + rect.width / 2) - width / 2, window.innerWidth - width - 12));
    const top = side === 'top' ? Math.max(8, rect.top - 8) : Math.min(window.innerHeight - 8, rect.bottom + 8);
    setPosition({ top, left, width });
  }, [side]);

  const show = useCallback(() => {
    window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => {
      updatePosition();
      setOpen(true);
    }, 300);
  }, [updatePosition]);
  const hide = useCallback(() => {
    window.clearTimeout(timeoutRef.current);
    setOpen(false);
    setPosition(null);
  }, []);
  const toggleTouch = useCallback(() => {
    if (open) hide();
    else { updatePosition(); setOpen(true); }
  }, [hide, open, updatePosition]);

  useEffect(() => () => window.clearTimeout(timeoutRef.current), []);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') hide(); };
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch' && childRef.current && !childRef.current.contains(event.target as Node)) hide();
    };
    const onResize = () => updatePosition();
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
    };
  }, [hide, open, updatePosition]);

  if (!isValidElement(children)) return children;
  const child = children as ReactElement<Record<string, unknown>>;
  const childProps = child.props as Record<string, unknown>;
  const describedBy = open ? [typeof childProps['aria-describedby'] === 'string' ? childProps['aria-describedby'] : '', tooltipId].filter(Boolean).join(' ') : childProps['aria-describedby'];
  const mergedProps: Record<string, unknown> = {
    'aria-describedby': describedBy || undefined,
    'data-tooltip-trigger': true,
    ref: (node: HTMLElement | null) => { childRef.current = node; },
    onMouseEnter: (event: React.MouseEvent<HTMLElement>) => { (childProps.onMouseEnter as ((event: React.MouseEvent<HTMLElement>) => void) | undefined)?.(event); show(); },
    onMouseLeave: (event: React.MouseEvent<HTMLElement>) => { (childProps.onMouseLeave as ((event: React.MouseEvent<HTMLElement>) => void) | undefined)?.(event); hide(); },
    onFocus: (event: React.FocusEvent<HTMLElement>) => { (childProps.onFocus as ((event: React.FocusEvent<HTMLElement>) => void) | undefined)?.(event); show(); },
    onBlur: (event: React.FocusEvent<HTMLElement>) => { (childProps.onBlur as ((event: React.FocusEvent<HTMLElement>) => void) | undefined)?.(event); hide(); },
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => { (childProps.onPointerDown as ((event: React.PointerEvent<HTMLElement>) => void) | undefined)?.(event); if (event.pointerType === 'touch') toggleTouch(); },
  };
  return <>
    {cloneElement(child, mergedProps)}
    {open && position && typeof document !== 'undefined' && createPortal(
      <div id={tooltipId} role="tooltip" className={twMerge('wasla-tooltip', side === 'bottom' && 'wasla-tooltip-bottom')} style={{ top: side === 'top' ? position.top : position.top, left: position.left, width: position.width }}>
        {translatedContent}
      </div>,
      document.body,
    )}
  </>;
}

export function InfoTip({ label, content }: { label: string; content: ReactNode }) {
  const { t } = useLocale();
  return (
    <Tooltip content={content}>
      <button type="button" className="wasla-info-tip" aria-label={t(label)}>
        <Info size={16} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

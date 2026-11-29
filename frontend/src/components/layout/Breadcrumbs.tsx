import { ChevronLeft } from 'lucide-react';
import { useLocale } from '../../i18n';
import { findNavEntry } from './navigation';

interface BreadcrumbsProps {
  path: string;
  title: string;
}

export function Breadcrumbs({ path, title }: BreadcrumbsProps) {
  const { dir, t } = useLocale();
  const entry = findNavEntry(path);
  const groupTitle = entry ? t(entry.group.title) : null;

  return (
    <nav className="header-breadcrumbs" aria-label={t('مسار التنقل')}>
      <ol>
        <li className="header-breadcrumb-home">
          <a href="/admin/dashboard">{t('الرئيسية')}</a>
        </li>
        {groupTitle && <>
          <li className="header-breadcrumb-separator" aria-hidden="true"><ChevronLeft size={13} /></li>
          <li className="header-breadcrumb-group">{groupTitle}</li>
        </>}
        <li className="header-breadcrumb-separator" aria-hidden="true"><ChevronLeft size={13} /></li>
        <li className="header-breadcrumb-current" aria-current="page" dir={dir}>{title}</li>
      </ol>
    </nav>
  );
}

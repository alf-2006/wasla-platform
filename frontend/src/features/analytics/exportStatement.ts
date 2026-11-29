import * as XLSX from 'xlsx';
import type { PlatformSettings } from '../platform/settings';
import { fileSlug } from '../platform/settings';
import { canvasesToPdfBlob, saveOrShareBlob, saveWorkbookFile } from '../reports/certificateRenderer';
import { BONUS_SOURCE_LABELS, type BonusStatementRow, type TeamAnalyticsRow } from './api';

const FONT_STACK = '"Cairo", "Tajawal", "IBM Plex Sans Arabic", "Segoe UI", sans-serif';

function formatDateArabic(iso: string, locale: 'ar' | 'en'): string {
  try {
    return new Date(iso).toLocaleDateString(locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'Africa/Cairo',
    });
  } catch {
    return iso.slice(0, 10);
  }
}

/** Export Member Bonus Ledger Statement as formatted Excel (.xlsx) */
export async function exportBonusStatementExcel(opts: {
  memberName: string;
  memberEmail?: string;
  rows: BonusStatementRow[];
  platform: PlatformSettings;
  locale: 'ar' | 'en';
}): Promise<void> {
  const isAr = opts.locale !== 'en';
  const totalPoints = opts.rows.reduce((sum, r) => sum + r.points, 0);
  const currentBalance = opts.rows[0]?.running_balance ?? totalPoints;

  const sheetRows = opts.rows.map((row) => ({
    [isAr ? 'التاريخ' : 'Date']: formatDateArabic(row.created_at, opts.locale),
    [isAr ? 'المصدر' : 'Source']: BONUS_SOURCE_LABELS[row.source_type] ?? row.source_type,
    [isAr ? 'السبب / التفاصيل' : 'Reason']: row.reason || row.task_title || row.evaluation_title || '—',
    [isAr ? 'المهمة / التقييم' : 'Reference']: row.task_title || row.evaluation_title || '—',
    [isAr ? 'المُصدر' : 'By']: row.author_name || '—',
    [isAr ? 'النقاط' : 'Points']: row.points,
    [isAr ? 'الرصيد التراكمي' : 'Running Balance']: row.running_balance,
  }));

  sheetRows.push({
    [isAr ? 'التاريخ' : 'Date']: isAr ? 'الإجمالي' : 'Summary',
    [isAr ? 'المصدر' : 'Source']: `${opts.rows.length} ${isAr ? 'حركة' : 'entries'}`,
    [isAr ? 'السبب / التفاصيل' : 'Reason']: opts.memberName,
    [isAr ? 'المهمة / التقييم' : 'Reference']: opts.memberEmail || '',
    [isAr ? 'المُصدر' : 'By']: opts.platform.platform_name,
    [isAr ? 'النقاط' : 'Points']: totalPoints,
    [isAr ? 'الرصيد التراكمي' : 'Running Balance']: currentBalance,
  });

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  ws['!cols'] = [{ wch: 16 }, { wch: 20 }, { wch: 40 }, { wch: 26 }, { wch: 20 }, { wch: 12 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  if (!wb.Workbook) wb.Workbook = {};
  wb.Workbook.Views = [{ RTL: isAr }];
  XLSX.utils.book_append_sheet(wb, ws, isAr ? 'كشف البونص' : 'Bonus Ledger');
  const safeMember = opts.memberName.replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_').slice(0, 30);
  await saveWorkbookFile(XLSX, wb, `${fileSlug(opts.platform)}-bonus-statement-${safeMember}.xlsx`);
}

/** Export Member Bonus Ledger Statement as crisp multi-page A4 Portrait Arabic RTL PDF */
export async function exportBonusStatementPdf(opts: {
  memberName: string;
  memberEmail?: string;
  rows: BonusStatementRow[];
  platform: PlatformSettings;
  locale: 'ar' | 'en';
}): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try { await document.fonts.ready; } catch { /* ignore */ }
  }
  const isAr = opts.locale !== 'en';
  const W = 1240;
  const H = 1754;
  const ROWS_PER_PAGE = 22;
  const pages: HTMLCanvasElement[] = [];
  const totalPages = Math.max(1, Math.ceil(opts.rows.length / ROWS_PER_PAGE));
  const primary = opts.platform.primary_color || '#C8412B';
  const netBalance = opts.rows[0]?.running_balance ?? opts.rows.reduce((s, r) => s + r.points, 0);
  const earnedSum = opts.rows.filter((r) => r.points > 0).reduce((s, r) => s + r.points, 0);
  const deductedSum = opts.rows.filter((r) => r.points < 0).reduce((s, r) => s + r.points, 0);

  for (let p = 0; p < totalPages; p++) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Header band
    ctx.fillStyle = primary;
    ctx.fillRect(0, 0, W, 170);

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = isAr ? 'right' : 'left';
    ctx.font = `800 34px ${FONT_STACK}`;
    ctx.fillText(
      isAr ? `كشف حساب البونص — ${opts.platform.platform_name}` : `Bonus Ledger Statement — ${opts.platform.platform_name}`,
      isAr ? W - 64 : 64,
      68,
    );
    ctx.font = `600 22px ${FONT_STACK}`;
    ctx.fillText(
      `${opts.memberName}${opts.memberEmail ? `  ·  ${opts.memberEmail}` : ''}`,
      isAr ? W - 64 : 64,
      118,
    );

    ctx.textAlign = isAr ? 'left' : 'right';
    ctx.font = `600 18px ${FONT_STACK}`;
    ctx.fillText(
      `${isAr ? 'صفحة' : 'Page'} ${p + 1} / ${totalPages}`,
      isAr ? 64 : W - 64,
      70,
    );
    ctx.fillText(formatDateArabic(new Date().toISOString(), opts.locale), isAr ? 64 : W - 64, 114);

    // Summary boxes on Page 1
    let y = 210;
    if (p === 0) {
      const boxW = (W - 128 - 40) / 3;
      const cards = [
        { label: isAr ? 'الرصيد الحالي' : 'Current Balance', value: `${netBalance >= 0 ? '+' : ''}${netBalance}`, color: primary },
        { label: isAr ? 'إجمالي المضاف' : 'Total Earned', value: `+${earnedSum}`, color: '#059669' },
        { label: isAr ? 'إجمالي الخصومات' : 'Deductions', value: `${deductedSum}`, color: '#DC2626' },
      ];
      cards.forEach((c, idx) => {
        const bx = isAr ? W - 64 - boxW - idx * (boxW + 20) : 64 + idx * (boxW + 20);
        ctx.fillStyle = '#F8F7F5';
        ctx.fillRect(bx, y, boxW, 96);
        ctx.strokeStyle = '#E5E2DC';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, y, boxW, 96);
        ctx.fillStyle = '#6B6660';
        ctx.textAlign = 'center';
        ctx.font = `700 18px ${FONT_STACK}`;
        ctx.fillText(c.label, bx + boxW / 2, y + 32);
        ctx.fillStyle = c.color;
        ctx.font = `900 32px ${FONT_STACK}`;
        ctx.fillText(c.value, bx + boxW / 2, y + 72);
      });
      y += 130;
    }

    // Table header
    const cols = isAr
      ? [
          { x: W - 72, align: 'right' as const, label: 'التاريخ' },
          { x: W - 245, align: 'right' as const, label: 'المصدر' },
          { x: W - 460, align: 'right' as const, label: 'التفاصيل' },
          { x: 250, align: 'center' as const, label: 'النقاط' },
          { x: 115, align: 'center' as const, label: 'الرصيد' },
        ]
      : [
          { x: 72, align: 'left' as const, label: 'Date' },
          { x: 245, align: 'left' as const, label: 'Source' },
          { x: 460, align: 'left' as const, label: 'Details' },
          { x: W - 250, align: 'center' as const, label: 'Points' },
          { x: W - 115, align: 'center' as const, label: 'Balance' },
        ];

    ctx.fillStyle = '#F2EFEA';
    ctx.fillRect(56, y, W - 112, 48);
    ctx.fillStyle = '#2B2724';
    ctx.font = `800 19px ${FONT_STACK}`;
    cols.forEach((col) => {
      ctx.textAlign = col.align;
      ctx.fillText(col.label, col.x, y + 30);
    });
    y += 56;

    const slice = opts.rows.slice(p * ROWS_PER_PAGE, (p + 1) * ROWS_PER_PAGE);
    if (slice.length === 0) {
      ctx.fillStyle = '#756F68';
      ctx.textAlign = 'center';
      ctx.font = `600 22px ${FONT_STACK}`;
      ctx.fillText(isAr ? 'لا توجد حركات بونص مسجلة في هذه الفترة.' : 'No bonus entries recorded in this range.', W / 2, y + 60);
    } else {
      slice.forEach((row, idx) => {
        if (idx % 2 === 1) {
          ctx.fillStyle = '#FAF9F7';
          ctx.fillRect(56, y - 6, W - 112, 54);
        }
        ctx.fillStyle = '#2B2724';
        ctx.font = `600 17px ${FONT_STACK}`;
        ctx.textAlign = cols[0].align;
        ctx.fillText(formatDateArabic(row.created_at, opts.locale), cols[0].x, y + 26);

        ctx.fillStyle = '#5C5751';
        ctx.textAlign = cols[1].align;
        ctx.fillText((BONUS_SOURCE_LABELS[row.source_type] ?? row.source_type).slice(0, 22), cols[1].x, y + 26);

        ctx.fillStyle = '#2B2724';
        ctx.textAlign = cols[2].align;
        const details = (row.reason || row.task_title || row.evaluation_title || '—').slice(0, 44);
        ctx.fillText(details, cols[2].x, y + 26);

        ctx.textAlign = cols[3].align;
        ctx.font = `800 19px ${FONT_STACK}`;
        ctx.fillStyle = row.points >= 0 ? '#059669' : '#DC2626';
        ctx.fillText(`${row.points >= 0 ? '+' : ''}${row.points}`, cols[3].x, y + 26);

        ctx.textAlign = cols[4].align;
        ctx.fillStyle = '#2B2724';
        ctx.fillText(`${row.running_balance}`, cols[4].x, y + 26);

        ctx.strokeStyle = '#ECE8E1';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(56, y + 48);
        ctx.lineTo(W - 56, y + 48);
        ctx.stroke();

        y += 54;
      });
    }

    pages.push(canvas);
  }

  const blob = await canvasesToPdfBlob(pages, 'portrait');
  const safeMember = opts.memberName.replace(/[^a-zA-Z0-9\u0600-\u06FF_-]/g, '_').slice(0, 30);
  await saveOrShareBlob(blob, `${fileSlug(opts.platform)}-bonus-statement-${safeMember}.pdf`);
}

/** Export Team Analytics Comparison as Excel (.xlsx) */
export async function exportTeamAnalyticsExcel(opts: {
  teams: TeamAnalyticsRow[];
  platform: PlatformSettings;
  locale: 'ar' | 'en';
}): Promise<void> {
  const isAr = opts.locale !== 'en';
  const rows = opts.teams.map((t) => ({
    [isAr ? 'الفريق' : 'Team']: t.team_name,
    [isAr ? 'مسؤول الفريق' : 'Team Lead']: t.lead_name || '—',
    [isAr ? 'عدد الأعضاء' : 'Members']: t.member_count,
    [isAr ? 'في إجازة الآن' : 'On Leave']: t.on_leave_count,
    [isAr ? 'التكليفات' : 'Assignments']: t.total_assignments,
    [isAr ? 'المعتمد' : 'Approved']: t.approved_assignments,
    [isAr ? 'نسبة الإنجاز %' : 'Approval %']: t.approval_rate,
    [isAr ? 'التسليم في الموعد %' : 'On-Time %']: t.on_time_rate ?? '—',
    [isAr ? 'إجمالي التعديلات' : 'Revisions']: t.total_revisions,
    [isAr ? 'متوسط التعديلات/مهمة' : 'Avg Revisions']: t.avg_revisions_per_task,
    [isAr ? 'مجموع البونص' : 'Total Bonus']: t.team_bonus_total,
    [isAr ? 'متوسط النقاط/عضو' : 'Avg Bonus/Member']: t.avg_bonus_per_member,
    [isAr ? 'متوسط التقييمات %' : 'Avg Eval %']: t.avg_evaluation_score ?? '—',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  if (!wb.Workbook) wb.Workbook = {};
  wb.Workbook.Views = [{ RTL: isAr }];
  XLSX.utils.book_append_sheet(wb, ws, isAr ? 'مقارنة الفرق' : 'Team Analytics');
  await saveWorkbookFile(XLSX, wb, `${fileSlug(opts.platform)}-team-analytics.xlsx`);
}

import { fileSlug, monogramOf, resolveFooterText, safeSheetName, type PlatformSettings } from '../platform/settings';
import { canvasesToPdfBlob, saveOrShareBlob, saveWorkbookFile } from './certificateRenderer';
import { formatMonthLabel, type MonthlyReportSummary } from './monthlyMetrics';

const FONT_STACK = '"Cairo", "Tajawal", "IBM Plex Sans Arabic", "Segoe UI", sans-serif';

function drawPageChrome(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  primary: string,
  platform: PlatformSettings,
  title: string,
  subtitle: string,
  pageNum: number,
  totalPages: number,
  isAr: boolean,
) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Header band
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, W, 170);

  ctx.direction = isAr ? 'rtl' : 'ltr';
  ctx.textBaseline = 'middle';

  // Monogram badge
  const badgeX = isAr ? W - 110 : 110;
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.beginPath();
  ctx.arc(badgeX, 85, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 36px ${FONT_STACK}`;
  ctx.textAlign = 'center';
  ctx.fillText(monogramOf(platform.short_name), badgeX, 88);

  // Title & subtitle
  const textX = isAr ? W - 175 : 175;
  ctx.textAlign = isAr ? 'right' : 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 40px ${FONT_STACK}`;
  ctx.fillText(title, textX, 66);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = `600 24px ${FONT_STACK}`;
  ctx.fillText(subtitle, textX, 118);

  // Footer
  ctx.strokeStyle = '#E5DFD5';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(70, H - 90);
  ctx.lineTo(W - 70, H - 90);
  ctx.stroke();

  ctx.fillStyle = '#6E655B';
  ctx.font = `600 20px ${FONT_STACK}`;
  ctx.textAlign = isAr ? 'right' : 'left';
  ctx.fillText(resolveFooterText(platform), isAr ? W - 70 : 70, H - 52);
  ctx.textAlign = isAr ? 'left' : 'right';
  ctx.fillText(
    isAr ? `صفحة ${pageNum} من ${totalPages}` : `Page ${pageNum} of ${totalPages}`,
    isAr ? 70 : W - 70,
    H - 52,
  );
}

/**
 * Generates a multi-page A4 Portrait Monthly Performance Report PDF using Canvas 2D + pdf-lib.
 * Native browser shaping guarantees crisp Arabic RTL tables & numbers on Web and Android APK.
 */
export async function exportMonthlyReportPdf(
  report: MonthlyReportSummary,
  platform: PlatformSettings,
  locale: 'ar' | 'en',
): Promise<void> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try { await document.fonts.ready; } catch { /* ignore */ }
  }

  const W = 1654;
  const H = 2339;
  const isAr = locale !== 'en';
  const primary = platform.primary_color || '#C8412B';
  const monthLabel = formatMonthLabel(report.monthKey, locale);
  const title = isAr
    ? `تقرير الأداء الشهري — ${platform.platform_name}`
    : `Monthly Performance Report — ${platform.platform_name}`;
  const subtitle = report.teamName
    ? `${monthLabel} · ${isAr ? 'الفريق:' : 'Team:'} ${report.teamName}`
    : monthLabel;

  const firstPageRows = 16;
  const nextPageRows = 26;
  const remaining = Math.max(0, report.memberRows.length - firstPageRows);
  const totalPages = 1 + Math.ceil(remaining / nextPageRows);

  const canvases: HTMLCanvasElement[] = [];

  for (let p = 0; p < totalPages; p++) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');

    drawPageChrome(ctx, W, H, primary, platform, title, subtitle, p + 1, totalPages, isAr);

    let y = 215;

    if (p === 0) {
      // 4 KPI Cards
      const kpis = isAr
        ? [
            { label: 'الأعضاء النشطون', value: String(report.activeMembersCount) },
            { label: 'نسبة إنجاز المهام', value: `${report.completionRate}%` },
            { label: 'الالتزام بالموعد', value: `${report.onTimeRate}%` },
            { label: 'إجمالي بونص الشهر', value: `${report.totalMonthlyBonus >= 0 ? '+' : ''}${report.totalMonthlyBonus}` },
          ]
        : [
            { label: 'Active Members', value: String(report.activeMembersCount) },
            { label: 'Task Completion', value: `${report.completionRate}%` },
            { label: 'On-Time Rate', value: `${report.onTimeRate}%` },
            { label: 'Monthly Bonus', value: `${report.totalMonthlyBonus >= 0 ? '+' : ''}${report.totalMonthlyBonus}` },
          ];

      const gap = 24;
      const cardW = (W - 140 - gap * 3) / 4;
      kpis.forEach((k, idx) => {
        const cx = isAr ? W - 70 - (idx + 1) * cardW - idx * gap : 70 + idx * (cardW + gap);
        ctx.fillStyle = '#F8F5EF';
        ctx.beginPath();
        ctx.roundRect(cx, y, cardW, 130, 18);
        ctx.fill();
        ctx.strokeStyle = '#E5DFD5';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#6E655B';
        ctx.font = `700 22px ${FONT_STACK}`;
        ctx.fillText(k.label, cx + cardW / 2, y + 42);
        ctx.fillStyle = primary;
        ctx.font = `900 44px ${FONT_STACK}`;
        ctx.fillText(k.value, cx + cardW / 2, y + 92);
      });
      y += 170;

      // Top Performers Strip
      if (report.topPerformers.length > 0) {
        ctx.textAlign = isAr ? 'right' : 'left';
        ctx.fillStyle = '#1B1917';
        ctx.font = `800 28px ${FONT_STACK}`;
        ctx.fillText(isAr ? 'أوائل الشهر' : 'Top Performers', isAr ? W - 70 : 70, y);
        y += 30;

        ctx.fillStyle = '#FFF9EC';
        ctx.beginPath();
        ctx.roundRect(70, y, W - 140, 118, 16);
        ctx.fill();
        ctx.strokeStyle = '#F2C97D';
        ctx.lineWidth = 2;
        ctx.stroke();

        const topSlice = report.topPerformers.slice(0, 3);
        const colW = (W - 180) / topSlice.length;
        topSlice.forEach((m, idx) => {
          const cx = isAr ? W - 90 - (idx + 1) * colW : 90 + idx * colW;
          ctx.textAlign = 'center';
          ctx.fillStyle = '#92400E';
          ctx.font = `800 22px ${FONT_STACK}`;
          ctx.fillText(`#${idx + 1}`, cx + colW / 2, y + 32);
          ctx.fillStyle = '#1B1917';
          ctx.font = `800 26px ${FONT_STACK}`;
          ctx.fillText(m.fullName.slice(0, 26), cx + colW / 2, y + 66);
          ctx.fillStyle = '#6E655B';
          ctx.font = `600 20px ${FONT_STACK}`;
          const pts = m.bonusInfinite ? '∞' : `${m.monthlyBonus >= 0 ? '+' : ''}${m.monthlyBonus}`;
          ctx.fillText(
            isAr ? `${m.approvedTasks} مهمة · بونص ${pts}` : `${m.approvedTasks} tasks · ${pts} pts`,
            cx + colW / 2,
            y + 98,
          );
        });
        y += 155;
      }
    }

    // Table Header
    const headers = isAr
      ? ['#', 'اسم العضو', 'المهام المعتمدة', 'الالتزام بالموعد', 'بونص الشهر', 'الإنجاز الكلي']
      : ['#', 'Member', 'Approved Tasks', 'On-Time', 'Monthly Bonus', 'Completion'];
    const colWidths = [90, 580, 240, 220, 200, 184];

    ctx.fillStyle = '#2A2520';
    ctx.beginPath();
    ctx.roundRect(70, y, W - 140, 62, 10);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 22px ${FONT_STACK}`;
    let cursor = isAr ? W - 70 : 70;
    headers.forEach((h, i) => {
      const cw = colWidths[i];
      ctx.textAlign = i === 1 ? (isAr ? 'right' : 'left') : 'center';
      const tx = i === 1 ? (isAr ? cursor - 16 : cursor + 16) : (isAr ? cursor - cw / 2 : cursor + cw / 2);
      ctx.fillText(h, tx, y + 32);
      cursor += isAr ? -cw : cw;
    });
    y += 72;

    const startIdx = p === 0 ? 0 : firstPageRows + (p - 1) * nextPageRows;
    const endIdx = p === 0 ? firstPageRows : startIdx + nextPageRows;
    const pageRows = report.memberRows.slice(startIdx, endIdx);

    pageRows.forEach((row, rIdx) => {
      const globalRank = startIdx + rIdx + 1;
      if (rIdx % 2 === 1) {
        ctx.fillStyle = '#FAF8F4';
        ctx.fillRect(70, y, W - 140, 62);
      }
      ctx.strokeStyle = '#ECE6DC';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(70, y + 62);
      ctx.lineTo(W - 70, y + 62);
      ctx.stroke();

      const cells = [
        String(globalRank),
        row.fullName.slice(0, 36),
        `${row.approvedTasks} / ${row.assignedTasks}`,
        `${row.onTimeRate}%`,
        row.bonusInfinite ? '∞' : `${row.monthlyBonus >= 0 ? '+' : ''}${row.monthlyBonus}`,
        `${row.completionRank}%`,
      ];

      let cx = isAr ? W - 70 : 70;
      cells.forEach((val, i) => {
        const cw = colWidths[i];
        ctx.fillStyle = i === 4 ? primary : '#1B1917';
        ctx.font = i === 1 || i === 4 ? `700 22px ${FONT_STACK}` : `600 21px ${FONT_STACK}`;
        ctx.textAlign = i === 1 ? (isAr ? 'right' : 'left') : 'center';
        const tx = i === 1 ? (isAr ? cx - 16 : cx + 16) : (isAr ? cx - cw / 2 : cx + cw / 2);
        ctx.fillText(val, tx, y + 32);
        cx += isAr ? -cw : cw;
      });
      y += 62;
    });

    canvases.push(canvas);
  }

  const pdfBlob = await canvasesToPdfBlob(canvases, 'portrait');
  const fileName = `${fileSlug(platform)}-monthly-report-${report.monthKey}.pdf`;
  await saveOrShareBlob(pdfBlob, fileName);
}

export async function exportMonthlyReportExcel(
  report: MonthlyReportSummary,
  platform: PlatformSettings,
  locale: 'ar' | 'en',
): Promise<void> {
  const XLSX = await import('xlsx');
  const isAr = locale !== 'en';
  const rows = report.memberRows.map((m, idx) =>
    isAr
      ? {
          'الترتيب': idx + 1,
          'الاسم': m.fullName,
          'البريد': m.email,
          'المهام المعتمدة': m.approvedTasks,
          'المهام المسندة': m.assignedTasks,
          'الالتزام بالموعد %': m.onTimeRate,
          'بونص الشهر': m.bonusInfinite ? '∞' : m.monthlyBonus,
          'إجمالي البونص': m.bonusInfinite ? '∞' : m.totalBonus,
          'الإنجاز %': m.completionRank,
        }
      : {
          Rank: idx + 1,
          Name: m.fullName,
          Email: m.email,
          Approved: m.approvedTasks,
          Assigned: m.assignedTasks,
          'On-Time %': m.onTimeRate,
          'Monthly Bonus': m.bonusInfinite ? '∞' : m.monthlyBonus,
          'Total Bonus': m.bonusInfinite ? '∞' : m.totalBonus,
          'Completion %': m.completionRank,
        },
  );
  const ws = XLSX.utils.json_to_sheet(rows);
  if (isAr) (ws as unknown as Record<string, unknown>)['!dir'] = 'rtl';
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName(report.monthKey));
  const fname = `${fileSlug(platform)}-monthly-report-${report.monthKey}.xlsx`;
  await saveWorkbookFile(XLSX, wb, fname);
}

import { saveOrShareNativeFile } from '../../lib/capacitor';
import { monogramOf, type PlatformSettings } from '../platform/settings';

export type CertificateThemeId = 'royal' | 'emerald' | 'gold' | 'midnight';

export interface CertificateOptions {
  recipientName: string;
  rankTitle: string;
  citation: string;
  periodLabel: string;
  issueDate: string;
  locale: 'ar' | 'en';
  platform: PlatformSettings;
  templateTheme?: CertificateThemeId;
  signatureLabel?: string;
  verificationCode?: string;
}

const FONT_STACK = '"Cairo", "Tajawal", "IBM Plex Sans Arabic", "Segoe UI", sans-serif';

const THEME_PALETTES: Record<
  CertificateThemeId,
  { bg0: string; bg1: string; bg2: string; dark: boolean; primaryOverride?: string; accentOverride?: string }
> = {
  royal: { bg0: '#FDFBF7', bg1: '#FFFDF9', bg2: '#F6F1E7', dark: false },
  emerald: { bg0: '#F4FBF8', bg1: '#FFFFFF', bg2: '#E7F6EF', dark: false, primaryOverride: '#047857', accentOverride: '#D97706' },
  gold: { bg0: '#FFFDF5', bg1: '#FEF9E7', bg2: '#F8ECC9', dark: false, primaryOverride: '#92400E', accentOverride: '#D97706' },
  midnight: { bg0: '#121526', bg1: '#1A1F38', bg2: '#0E1120', dark: true, primaryOverride: '#F59E0B', accentOverride: '#FBBF24' },
};

async function loadImageSafe(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 4000);
    img.onload = () => { window.clearTimeout(timer); resolve(img); };
    img.onerror = () => { window.clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Renders a crisp A4-landscape appreciation certificate via HTML5 Canvas 2D
 * with native browser Arabic RTL shaping, platform brand identity, theme palette,
 * and verification code seal.
 */
export async function renderCertificateCanvas(opts: CertificateOptions): Promise<HTMLCanvasElement> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try { await document.fonts.ready; } catch { /* ignore */ }
  }

  const W = 2100;
  const H = 1485;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const isAr = opts.locale !== 'en';
  const palette = THEME_PALETTES[opts.templateTheme ?? 'royal'] ?? THEME_PALETTES.royal;
  const primary = palette.primaryOverride || opts.platform.primary_color || '#C8412B';
  const accent = palette.accentOverride || opts.platform.accent_color || '#D97706';

  ctx.direction = isAr ? 'rtl' : 'ltr';
  ctx.textBaseline = 'middle';

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, palette.bg0);
  bg.addColorStop(0.5, palette.bg1);
  bg.addColorStop(1, palette.bg2);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative corner radial glow
  const glow = ctx.createRadialGradient(W / 2, 260, 40, W / 2, 260, 820);
  glow.addColorStop(0, `${primary}22`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Outer frame
  ctx.strokeStyle = primary;
  ctx.lineWidth = 10;
  ctx.strokeRect(56, 56, W - 112, H - 112);

  // Inner refined accent frame
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(82, 82, W - 164, H - 164);

  // Corner diamonds
  const corners = [
    [82, 82],
    [W - 82, 82],
    [82, H - 82],
    [W - 82, H - 82],
  ];
  ctx.fillStyle = primary;
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 16);
    ctx.lineTo(cx + 16, cy);
    ctx.lineTo(cx, cy + 16);
    ctx.lineTo(cx - 16, cy);
    ctx.closePath();
    ctx.fill();
  }

  // Logo or monogram at top center
  const logoImg = await loadImageSafe(opts.platform.logo_url);
  const logoY = 200;
  if (logoImg) {
    const maxDim = 136;
    const scale = Math.min(maxDim / logoImg.naturalWidth, maxDim / logoImg.naturalHeight);
    const dw = logoImg.naturalWidth * scale;
    const dh = logoImg.naturalHeight * scale;
    ctx.drawImage(logoImg, (W - dw) / 2, logoY - dh / 2, dw, dh);
  } else {
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.arc(W / 2, logoY, 64, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 54px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText(monogramOf(opts.platform.short_name), W / 2, logoY + 4);
  }

  const inkMain = palette.dark ? '#F8FAFC' : '#1B1917';
  const inkSub = palette.dark ? '#CBD5E1' : '#524940';
  const inkMuted = palette.dark ? '#94A3B8' : '#6E655B';
  const inkBody = palette.dark ? '#E2E8F0' : '#3D3731';

  // Platform Name
  ctx.textAlign = 'center';
  ctx.fillStyle = inkSub;
  ctx.font = `700 34px ${FONT_STACK}`;
  ctx.fillText(opts.platform.platform_name, W / 2, 315);

  // Main Certificate Heading
  ctx.fillStyle = primary;
  ctx.font = `900 84px ${FONT_STACK}`;
  ctx.fillText(isAr ? 'شهادة تقدير وتميّز' : 'Certificate of Appreciation', W / 2, 430);

  // Accent divider
  ctx.fillStyle = accent;
  ctx.fillRect(W / 2 - 190, 495, 380, 5);

  // Intro line
  ctx.fillStyle = inkSub;
  ctx.font = `600 34px ${FONT_STACK}`;
  ctx.fillText(
    isAr ? `تتقدم إدارة ${opts.platform.short_name} بخالص الشكر والتقدير إلى` : `Proudly presented by ${opts.platform.short_name} to`,
    W / 2,
    575,
  );

  // Recipient Name
  ctx.fillStyle = inkMain;
  ctx.font = `900 82px ${FONT_STACK}`;
  ctx.fillText(opts.recipientName, W / 2, 695);

  // Underline under name
  const nameWidth = Math.min(980, Math.max(420, ctx.measureText(opts.recipientName).width + 80));
  ctx.fillStyle = `${primary}55`;
  ctx.fillRect(W / 2 - nameWidth / 2, 758, nameWidth, 4);

  // Achievement / Rank pill
  if (opts.rankTitle.trim()) {
    ctx.font = `800 36px ${FONT_STACK}`;
    const pillText = opts.rankTitle.trim();
    const pillW = Math.min(1260, ctx.measureText(pillText).width + 96);
    const pillX = W / 2 - pillW / 2;
    const pillY = 815;
    ctx.fillStyle = `${accent}26`;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, 72, 36);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = palette.dark ? '#FDE68A' : '#78350F';
    ctx.fillText(pillText, W / 2, pillY + 37);
  }

  // Citation body (wrapped up to 3 lines)
  ctx.fillStyle = inkBody;
  ctx.font = `500 34px ${FONT_STACK}`;
  const citationLines = wrapCanvasText(ctx, opts.citation, 1460).slice(0, 3);
  citationLines.forEach((line, idx) => {
    ctx.fillText(line, W / 2, 965 + idx * 56);
  });

  // Footer: Period / Date & Admin Signature
  const footerY = 1260;
  ctx.strokeStyle = palette.dark ? '#334155' : '#D6CEC2';
  ctx.lineWidth = 2;

  // Left block (Date & Period)
  ctx.beginPath();
  ctx.moveTo(270, footerY);
  ctx.lineTo(730, footerY);
  ctx.stroke();
  ctx.fillStyle = inkMain;
  ctx.font = `700 30px ${FONT_STACK}`;
  ctx.fillText(opts.periodLabel || opts.issueDate, 500, footerY - 36);
  ctx.fillStyle = inkMuted;
  ctx.font = `600 24px ${FONT_STACK}`;
  ctx.fillText(isAr ? `تاريخ الإصدار: ${opts.issueDate}` : `Issued: ${opts.issueDate}`, 500, footerY + 36);

  // Right block (Signature)
  const signature = opts.signatureLabel?.trim() || opts.platform.admin_signature;
  ctx.beginPath();
  ctx.moveTo(W - 730, footerY);
  ctx.lineTo(W - 270, footerY);
  ctx.stroke();
  ctx.fillStyle = primary;
  ctx.font = `800 34px ${FONT_STACK}`;
  ctx.fillText(signature, W - 500, footerY - 36);
  ctx.fillStyle = inkMuted;
  ctx.font = `600 24px ${FONT_STACK}`;
  ctx.fillText(isAr ? 'اعتماد وتوقيع الإدارة' : 'Authorized Signature', W - 500, footerY + 36);

  // Center verification seal & code
  if (opts.verificationCode?.trim()) {
    const code = opts.verificationCode.trim().toUpperCase();
    ctx.fillStyle = `${primary}18`;
    ctx.strokeStyle = `${primary}66`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 210, footerY - 36, 420, 72, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = inkMuted;
    ctx.font = `700 18px ${FONT_STACK}`;
    ctx.fillText(isAr ? 'كود التحقق الرسمي' : 'VERIFICATION CODE', W / 2, footerY - 12);
    ctx.fillStyle = primary;
    ctx.font = `800 24px monospace`;
    ctx.fillText(code, W / 2, footerY + 18);
  }

  return canvas;
}

export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG export failed'));
    }, 'image/png', 1);
  });
}

export async function canvasesToPdfBlob(
  canvases: readonly HTMLCanvasElement[],
  orientation: 'landscape' | 'portrait',
): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const pageW = orientation === 'landscape' ? 841.89 : 595.28;
  const pageH = orientation === 'landscape' ? 595.28 : 841.89;

  for (const canvas of canvases) {
    const pngBlob = await canvasToPngBlob(canvas);
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
    const embedded = await pdfDoc.embedPng(pngBytes);
    const page = pdfDoc.addPage([pageW, pageH]);
    page.drawImage(embedded, { x: 0, y: 0, width: pageW, height: pageH });
  }

  const pdfBytes = await pdfDoc.save();
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  return new Blob([copy.buffer], { type: 'application/pdf' });
}

export async function saveOrShareBlob(blob: Blob, fileName: string): Promise<'shared' | 'downloaded'> {
  const nativeResult = await saveOrShareNativeFile(blob, fileName, { share: true });
  if (nativeResult) {
    return nativeResult;
  }

  if (typeof navigator !== 'undefined' && 'share' in navigator && 'canShare' in navigator) {
    try {
      const file = new File([blob], fileName, { type: blob.type });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: fileName });
        return 'shared';
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return 'shared';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'downloaded';
}

export async function saveWorkbookFile<TWorkbook>(
  xlsxModule: { write: (wb: TWorkbook, opts: { bookType: 'xlsx'; type: 'array' }) => unknown },
  workbook: TWorkbook,
  fileName: string,
): Promise<'shared' | 'downloaded'> {
  const buffer = xlsxModule.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer | Uint8Array;
  const blob = new Blob([buffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  return saveOrShareBlob(blob, fileName);
}

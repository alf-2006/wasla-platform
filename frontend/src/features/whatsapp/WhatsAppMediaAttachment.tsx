import { useEffect, useRef, useState } from 'react';
import { FileText, Image as ImageIcon, Paperclip, Trash2 } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import { uploadWhatsAppMedia, WHATSAPP_MEDIA_MAX_BYTES, type WhatsAppMediaRef } from './api';

interface Props {
  value: WhatsAppMediaRef | null;
  onChange: (media: WhatsAppMediaRef | null) => void;
  disabled?: boolean;
}

export function WhatsAppMediaAttachment({ value, onChange, disabled }: Props) {
  useLocale();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleSelect = async (file: File | null) => {
    if (!file) return;
    if (file.size > WHATSAPP_MEDIA_MAX_BYTES) {
      toast.error(translate("حجم الملف لازم يكون أقل من 10 ميجابايت."));
      return;
    }
    setUploading(true);
    try {
      const ref = await uploadWhatsAppMedia(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(file.type.startsWith('image/') ? URL.createObjectURL(file) : null);
      onChange(ref);
      toast.success(translate("تم تجهيز المرفق للإرسال."));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر رفع المرفق."));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleRemove = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    onChange(null);
  };

  const isImage = value?.mimeType.startsWith('image/');

  return (
    <div className="grid min-w-0 gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3" dir={localeDirection()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
          <Paperclip size={15} className="text-primary dark:text-link" aria-hidden="true" />
          {translate("مرفق مع الرسالة (اختياري)")}
        </span>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf,.docx,.xlsx"
          className="hidden"
          onChange={(e) => void handleSelect(e.target.files?.[0] ?? null)}
        />
        {!value ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={uploading}
            loadingText={translate("بنرفع المرفق...")}
            disabled={disabled || uploading}
            onClick={() => inputRef.current?.click()}
            icon={<Paperclip size={14} aria-hidden="true" />}
          >
            {translate("إرفاق صورة أو ملف")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled}
            onClick={handleRemove}
            icon={<Trash2 size={14} aria-hidden="true" />}
          >
            {translate("إزالة المرفق")}
          </Button>
        )}
      </div>

      {!value ? (
        <p className="text-xs text-[var(--text-muted)]">
          {translate("يدعم صور PNG/JPG/WEBP أو مستندات PDF/Word/Excel حتى 10 ميجابايت — النص هيوصل كـ Caption مع المرفق.")}
        </p>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
          {previewUrl && isImage ? (
            <img src={previewUrl} alt={value.fileName} className="size-12 shrink-0 rounded-lg object-cover" />
          ) : (
            <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-[var(--primary-soft)] text-primary dark:text-link">
              {isImage ? <ImageIcon size={20} aria-hidden="true" /> : <FileText size={20} aria-hidden="true" />}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-[var(--text)]">{value.fileName}</p>
            <p className="text-xs text-[var(--text-muted)]">{value.mimeType}</p>
          </div>
        </div>
      )}
    </div>
  );
}

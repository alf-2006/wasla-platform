import { translate } from '../../i18n';
import { useState } from 'react';
import { toast } from '../../store/toast';
import { baseTemplateOf, useCanEditTemplates, useMessageTemplates, useUpdateMessageTemplates } from './api';
import type { MessageKind } from './messageTemplate';

/**
 * مسودة رسالة واتساب لإرسال واحد: بتبدأ من القالب الأساسي (المحفوظ أو المدمج)،
 * والتعديل بيفضل للإرسال ده بس إلا لو المسؤول اختار «احفظه كقالب أساسي».
 */
export function useTemplateDraft(kind: MessageKind, enabled: boolean) {
  const templates = useMessageTemplates(enabled);
  const save = useUpdateMessageTemplates();
  const canEdit = useCanEditTemplates();
  const [draft, setDraft] = useState<string | null>(null);
  const baseTemplate = baseTemplateOf(templates.data, kind);
  const template = draft ?? baseTemplate;
  const customized = draft !== null && template.trim() !== baseTemplate.trim();

  const saveAsBase = () => {
    save.mutate({ [kind]: template }, {
      onSuccess: () => {
        setDraft(null);
        toast.success(kind === 'task' ? translate("اتحفظ كقالب أساسي لرسائل المهام.") : translate("اتحفظ كقالب أساسي لرسائل الإعلانات."));
      },
      onError: (cause) => toast.error(cause instanceof Error ? cause.message : translate("معرفناش نحفظ القالب.")),
    });
  };

  return {
    template,
    setTemplate: setDraft as (value: string) => void,
    reset: () => setDraft(null),
    baseTemplate,
    customized,
    /** اللي يتبعت للخدمة: النص المعدّل بس — غير كده الخدمة بتستخدم القالب المحفوظ بنفسها */
    message: customized && template.trim() ? template : undefined,
    /** undefined = الزرار مش هيظهر (مفيش صلاحية أو الهجرة مش متطبقة) */
    saveAsBase: templates.data?.available && canEdit ? saveAsBase : undefined,
    saving: save.isPending,
  };
}

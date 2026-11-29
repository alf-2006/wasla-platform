import { translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Cloud, Play, Send, Square } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Modal } from '../../components/ui/Modal';
import { useMembers } from '../members/api';
import { useTasks } from '../tasks/api';
import { getCloudStatus, sendCloudTasks, setCloudEnabled } from './api';

export default function WhatsAppCloudPage() {
  useLocale();
  const [taskId, setTaskId] = useState('');
  const [memberIds, setMemberIds] = useState<number[]>([]);
  const [consent, setConsent] = useState(false);
  const [openModal, setOpenModal] = useState(false);

  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ['cloud-status'], queryFn: getCloudStatus, retry: false });
  const tasks = useTasks();
  const members = useMembers();

  const toggleStatus = useMutation({
    mutationFn: setCloudEnabled,
    onSuccess: (data) => queryClient.setQueryData(['cloud-status'], data),
  });

  const dispatch = useMutation({
    mutationFn: () => sendCloudTasks(Number(taskId), memberIds, consent),
  });

  const task = tasks.data?.find((item) => String(item.id) === taskId);

  const eligible = useMemo(() => {
    if (!task || !members.data) return [];
    const assigned = task.assigned_to === 'ALL' ? null : new Set((Array.isArray(task.assigned_to) ? task.assigned_to : []).map(String));
    return members.data.filter(
      (member) => member.phone?.trim() && (!assigned || assigned.has(String(member.id))) && member.work_status !== 'inactive'
    );
  }, [members.data, task]);

  const toggleMember = (id: number) => {
    setMemberIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const selectAll = () => setMemberIds(eligible.map((item) => item.id));
  const deselectAll = () => setMemberIds([]);
  const closeModal = () => {
    setOpenModal(false);
    setConsent(false);
  };
  const recipientSummary = translatePlural(memberIds.length, {
    ar: {
      zero: 'مفيش مستلمين',
      one: 'مستلم واحد',
      two: 'مستلمان',
      few: '{count} مستلمين',
      many: '{count} مستلمًا',
      other: '{count} مستلم',
    },
    en: { zero: 'No recipients', one: '1 recipient', other: '{count} recipients' },
  });

  return (
    <section className="grid min-w-0 gap-4" dir={localeDirection()}>
      <header className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link">
          <Cloud aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[var(--fs-xl)] font-bold text-[var(--text)]">{translate("ربط واتساب السحابي (الرسمي)")}</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--text-muted)]">{translate("استخدم Meta Cloud API عشان تبعت الإشعارات بشكل رسمي ومعتمد وعلى دفعات (لحد 50 رسالة).")}</p>
        </div>
      </header>

      <Card className={`grid min-w-0 gap-4 border-s-4 ${status.data?.enabled ? 'border-s-emerald-500' : 'border-s-[var(--text-muted)]'}`}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 font-bold">
            {status.isLoading ? <span className="text-[var(--text-muted)]">{translate("بنراجع...")}</span> : status.data?.enabled ? <CheckCircle2 className="shrink-0 text-emerald-600" aria-hidden="true" /> : <AlertTriangle className="shrink-0 text-amber-600" aria-hidden="true" />}
            <span className="min-w-0 break-words">
              {status.isLoading ? '' : !status.data?.configured ? translate("الخدمة مش مجهزة") : status.data.enabled ? translate("الخدمة مفعلة وجاهزة للبعت") : translate("الخدمة واقفة دلوقتي")}
            </span>
          </div>
          {status.data?.configured && (
            <Button
              variant={status.data.enabled ? 'secondary' : 'primary'}
              icon={status.data.enabled ? <Square size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
              disabled={toggleStatus.isPending}
              onClick={() => toggleStatus.mutate(!status.data.enabled)}
              fullOnMobile
            >
              {status.data.enabled ? translate("وقف البوت") : translate("فعّل البوت")}
            </Button>
          )}
        </div>
        {!status.data?.configured && !status.isLoading && (
          <p className="break-words text-sm leading-6 text-[var(--text-muted)]">{translate("إعدادات Cloud API مش كاملة على السيرفر (Edge Function). اتأكد من إعداد ")}<code>WHATSAPP_ACCESS_TOKEN</code>{translate(" والباقي حسب دليل التشغيل.")}</p>
        )}
        {status.isError && <p role="alert" className="break-words text-sm text-[var(--danger)]">{status.error.message}</p>}
        {toggleStatus.isError && <p role="alert" className="break-words text-sm text-[var(--danger)]">{toggleStatus.error.message}</p>}
      </Card>

      <Card className="grid min-w-0 gap-4">
        <label className="grid min-w-0 w-full gap-2 text-sm font-bold">
          <span>{translate("اختار المهمة")}</span>
          <span className="block min-w-0 w-full max-w-full">
            <select
              className="block min-h-11 w-full max-w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--text)]"
              value={taskId}
              onChange={(event) => {
                setTaskId(event.target.value);
                setMemberIds([]);
                dispatch.reset();
              }}
            >
              <option value="">{translate("اختار مهمة...")}</option>
              {(tasks.data ?? []).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </span>
          {task && <p className="break-words text-xs font-normal leading-5 text-[var(--text-muted)]">{translate("المهمة المحددة بالكامل: ")}<b className="text-[var(--text)]">{task.title}</b></p>}
        </label>

        {tasks.isLoading && <p role="status" className="text-sm text-[var(--text-muted)]">{translate("بنحمّل المهام...")}</p>}
        {!tasks.isLoading && !tasks.isError && tasks.data?.length === 0 && <p className="text-sm leading-6 text-[var(--text-muted)]">{translate("مفيش مهام متاحة للاختيار دلوقتي.")}</p>}
        {tasks.isError && <p role="alert" className="text-sm text-[var(--danger)]">{translate("منعرفناش نحمّل المهام. ")}<button type="button" className="min-h-11 underline" onClick={() => void tasks.refetch()}>{translate("جرّب تاني")}</button></p>}

        {task && (
          <>
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--text)]">{translate("اختار الأعضاء عشان تبعت لهم (")}{memberIds.length}{translate(" محدد)")}</h3>
              {eligible.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <button type="button" className="min-h-11 text-sm font-bold text-[var(--primary-text)] hover:underline" onClick={selectAll}>{translate("تحديد الكل")}</button>
                  <button type="button" className="min-h-11 text-sm text-[var(--text-muted)] hover:underline" onClick={deselectAll}>{translate("إلغاء التحديد")}</button>
                </div>
              )}
            </div>

            {members.isLoading ? (
              <p role="status" className="text-sm text-[var(--text-muted)]">{translate("بنحمّل الأعضاء...")}</p>
            ) : members.isError ? (
              <p role="alert" className="text-sm leading-6 text-[var(--danger)]">{members.error instanceof Error ? members.error.message : translate("منعرفناش نحمّل الأعضاء.")}</p>
            ) : !eligible.length ? (
              <p className="text-sm leading-6 text-[var(--text-muted)]">{translate("مفيش عضو مكلف عنده رقم تليفون صالح.")}</p>
            ) : (
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                {eligible.map((member) => {
                  const selected = memberIds.includes(member.id);
                  return (
                    <button
                      type="button"
                      key={member.id}
                      aria-pressed={selected}
                      className={`flex min-h-12 min-w-0 items-center gap-3 rounded-xl border p-3 text-start transition-colors ${selected ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'}`}
                      onClick={() => {
                        toggleMember(member.id);
                        dispatch.reset();
                      }}
                    >
                      <span className="min-w-0 flex-1"><b className="block break-words text-sm leading-6">{member.full_name}</b><small dir="ltr" className="block text-start text-[var(--text-muted)]">{member.phone}</small></span>
                      <span className="shrink-0 text-xs font-bold text-[var(--text-muted)]">{selected ? translate("محدد") : translate("اختيار")}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="grid min-w-0 gap-3 border-t border-[var(--border)] pt-4">
              <Button icon={<Send size={17} aria-hidden="true" />} disabled={!status.data?.enabled || memberIds.length === 0 || dispatch.isPending} onClick={() => setOpenModal(true)} fullOnMobile>{translate("كمّل وراجع الإرسال")}</Button>
              {!status.data?.enabled && <p className="text-sm leading-6 text-[var(--text-muted)]">{translate("لازم تفعّل البوت اللي فوق الأول عشان تقدر تبعت.")}</p>}

              {dispatch.error && <p role="alert" className="flex min-w-0 items-start gap-2 text-sm text-[var(--danger)]"><AlertTriangle className="mt-0.5 shrink-0" size={17} aria-hidden="true" /><span className="break-words">{dispatch.error.message}</span></p>}
              {dispatch.data && <div className="min-w-0 rounded-xl border border-[var(--border)] p-4 text-sm leading-6"><p className="mb-2 flex items-center gap-2 font-bold text-[var(--text)]"><CheckCircle2 size={18} aria-hidden="true" />{translate("نتيجة البعت:")}</p><ul className="list-inside list-disc"><li>{translate("اتبعت بنجاح لـ: ")}<b>{dispatch.data.sent}</b></li><li>{translate("البعت فشل لـ: ")}<b>{dispatch.data.failed}</b></li>{dispatch.data.errors.length > 0 && <li className="break-words text-[var(--danger)]">{translate("الأخطاء: ")}{dispatch.data.errors.join('، ')}</li>}</ul></div>}
            </div>
          </>
        )}
      </Card>

      <Modal
        isOpen={openModal}
        onClose={closeModal}
        title={translate("أكد إرسال الدفعة")}
        subtitle={`${recipientSummary} — ${task?.title ?? ''}`}
        maxWidth="lg"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={closeModal} disabled={dispatch.isPending} fullOnMobile>{translate("إلغاء")}</Button>
            <Button disabled={!consent || dispatch.isPending} icon={<Send size={16} aria-hidden="true" />} onClick={() => { dispatch.mutate(); closeModal(); }} fullOnMobile>
              {dispatch.isPending ? translate("بنَبعت...") : translate("ابدأ البعت")}
            </Button>
          </div>
        }
      >
        <div className="grid min-w-0 gap-4" dir={localeDirection()}>
          <div className="grid gap-1 rounded-xl border border-[var(--primary)]/25 bg-[var(--primary-soft)] p-4 text-sm leading-6">
            <strong className="text-[var(--text)]">{recipientSummary}</strong>
            <span className="break-words text-[var(--text-2)]">{translate("سيتم إرسال الرسائل للمستلمين المحددين. راجع الأسماء والمحتوى قبل التأكيد.")}</span>
          </div>
          <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-6">
            <p className="break-words">{translate("هيتبعت رسالة باستخدام القالب الرسمي ")}<b>{status.data?.templateName || 'wasla_task_assignment'}</b>{translate(" للأعضاء اللي اخترتهم.")}</p>
          </div>
          <label className="flex min-w-0 items-start gap-3 rounded-xl border border-amber-300 p-3 text-sm leading-6 dark:border-amber-900">
            <input type="checkbox" className="mt-1 size-5 shrink-0 accent-[var(--primary)]" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>{translate("بأكد إن الأعضاء دول وافقوا قبل كده على استلام رسائل واتساب، وإن المحتوى خاص بالمهام المتسندة لهم بس.")}</span>
          </label>
        </div>
      </Modal>
    </section>
  );
}

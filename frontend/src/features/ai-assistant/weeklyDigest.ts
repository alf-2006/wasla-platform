import type { Member, Note, Task } from '../../types/db';
import { parseDeadline } from '../../lib/dateUtils';
import { parseNoteBonus } from '../reports/monthlyMetrics';
import { translate, translatePlural } from '../../i18n';

export interface AtRiskMemberSignal {
  memberId: number;
  name: string;
  overdueCount: number;
  pendingCount: number;
  daysSinceLastActivity: number | null;
  reason: string;
}

export interface WeeklyDigestMetrics {
  generatedAt: string;
  activeMembers: number;
  approvalsLast7d: number;
  submissionsLast7d: number;
  overdueAssignments: number;
  netBonusLast7d: number;
  atRiskMembers: AtRiskMemberSignal[];
  topActiveLast7d: Array<{ memberId: number; name: string; approvedLast7d: number }>;
}

const DAY_MS = 86_400_000;

export function buildWeeklyDigestMetrics(
  members: readonly Member[],
  tasks: readonly Task[],
  notes: readonly Note[],
  now: Date = new Date(),
): WeeklyDigestMetrics {
  const nowMs = now.getTime();
  const sevenDaysAgo = nowMs - 7 * DAY_MS;
  const fourteenDaysAgo = nowMs - 14 * DAY_MS;

  const activeMembers = members.filter((m) => m.work_status !== 'inactive');
  const realTasks = tasks.filter((t) => !t.title?.startsWith('[[WASLA_'));

  let approvalsLast7d = 0;
  let submissionsLast7d = 0;
  let overdueAssignments = 0;
  let netBonusLast7d = 0;

  for (const n of notes) {
    const ts = Date.parse(n.created_at || n.date || '');
    if (Number.isFinite(ts) && ts >= sevenDaysAgo) {
      netBonusLast7d += parseNoteBonus(n.text);
    }
  }

  const atRiskMembers: AtRiskMemberSignal[] = [];
  const activeScores: Array<{ memberId: number; name: string; approvedLast7d: number }> = [];

  for (const m of activeMembers) {
    let overdueCount = 0;
    let pendingCount = 0;
    let assignedCount = 0;
    let approvedLast7d = 0;
    let lastActivityMs: number | null = null;

    for (const task of realTasks) {
      const assigned =
        task.assigned_to === 'ALL' ||
        (Array.isArray(task.assigned_to) && task.assigned_to.map(String).includes(String(m.id)));
      if (!assigned) continue;
      assignedCount++;

      const entry = task.tracking?.[String(m.id)];
      const st = entry?.status ?? 'pending';
      const updatedMs = entry?.updated_at ? Date.parse(entry.updated_at) : NaN;
      if (Number.isFinite(updatedMs)) {
        if (lastActivityMs === null || updatedMs > lastActivityMs) lastActivityMs = updatedMs;
        if (st === 'approved' && updatedMs >= sevenDaysAgo) {
          approvalsLast7d++;
          approvedLast7d++;
        }
        if ((st === 'under_review' || st === 'approved') && updatedMs >= sevenDaysAgo) {
          submissionsLast7d++;
        }
      }

      if (st !== 'approved' && st !== 'under_review') {
        pendingCount++;
        const deadline = task.has_deadline ? parseDeadline(task.deadline_date) : null;
        if (deadline && deadline.getTime() < nowMs) {
          overdueCount++;
          overdueAssignments++;
        }
      }
    }

    if (approvedLast7d > 0) {
      activeScores.push({ memberId: m.id, name: m.full_name, approvedLast7d });
    }

    const daysSinceLastActivity =
      lastActivityMs !== null ? Math.max(0, Math.floor((nowMs - lastActivityMs) / DAY_MS)) : null;

    const inactive14d = assignedCount > 0 && (lastActivityMs === null || lastActivityMs < fourteenDaysAgo);
    if (overdueCount >= 1 || pendingCount >= 3 || (inactive14d && pendingCount >= 1)) {
      const reasons: string[] = [];
      if (overdueCount > 0) {
        reasons.push(translatePlural(overdueCount, {
          ar: {
            one: 'مهمة متأخرة واحدة',
            two: 'مهمتان متأخرتان',
            few: '{count} مهام متأخرة',
            many: '{count} مهمة متأخرة',
            other: '{count} مهمة متأخرة',
          },
          en: { one: 'One overdue task', other: '{count} overdue tasks' },
        }));
      }
      if (pendingCount >= 2) {
        reasons.push(translatePlural(pendingCount, {
          ar: {
            one: 'مهمة غير مسلّمة واحدة',
            two: 'مهمتان غير مسلّمتين',
            few: '{count} مهام غير مسلّمة',
            many: '{count} مهمة غير مسلّمة',
            other: '{count} مهمة غير مسلّمة',
          },
          en: { one: 'One unsubmitted task', other: '{count} unsubmitted tasks' },
        }));
      }
      if (inactive14d) {
        reasons.push(daysSinceLastActivity !== null
          ? translatePlural(daysSinceLastActivity, {
            ar: {
              one: 'بدون نشاط منذ يوم واحد',
              two: 'بدون نشاط منذ يومين',
              few: 'بدون نشاط منذ {count} أيام',
              many: 'بدون نشاط منذ {count} يوماً',
              other: 'بدون نشاط منذ {count} يوم',
            },
            en: { one: 'No activity for one day', other: 'No activity for {count} days' },
          })
          : translate('لم يسجّل نشاطاً مؤخراً'));
      }
      atRiskMembers.push({
        memberId: m.id,
        name: m.full_name,
        overdueCount,
        pendingCount,
        daysSinceLastActivity,
        reason: reasons.join(' · '),
      });
    }
  }

  atRiskMembers.sort((a, b) => b.overdueCount - a.overdueCount || b.pendingCount - a.pendingCount);
  activeScores.sort((a, b) => b.approvedLast7d - a.approvedLast7d);

  return {
    generatedAt: now.toISOString(),
    activeMembers: activeMembers.length,
    approvalsLast7d,
    submissionsLast7d,
    overdueAssignments,
    netBonusLast7d,
    atRiskMembers: atRiskMembers.slice(0, 12),
    topActiveLast7d: activeScores.slice(0, 5),
  };
}

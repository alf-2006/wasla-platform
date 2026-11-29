import type { Member, Note, Task } from '../../types/db';
import { calculateBonus } from '../dashboard/metrics';
import { parseDeadline } from '../../lib/dateUtils';

export interface MonthlyMemberRow {
  id: number;
  fullName: string;
  email: string;
  phone: string | null;
  assignedTasks: number;
  approvedTasks: number;
  onTimeTasks: number;
  onTimeRate: number;
  monthlyBonus: number;
  totalBonus: number;
  bonusInfinite: boolean;
  completionRank: number;
}

export interface MonthlyReportSummary {
  monthKey: string;
  teamName: string | null;
  activeMembersCount: number;
  tasksInMonth: number;
  totalAssignments: number;
  approvedAssignments: number;
  onTimeAssignments: number;
  completionRate: number;
  onTimeRate: number;
  totalMonthlyBonus: number;
  topPerformers: MonthlyMemberRow[];
  memberRows: MonthlyMemberRow[];
}

const BONUS_RE = /\[B:([+-]?[0-9]{1,9})\]/;

export function parseNoteBonus(text: string | null | undefined): number {
  if (!text) return 0;
  const match = text.match(BONUS_RE);
  return match ? Number(match[1]) : 0;
}

export function currentMonthKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatMonthLabel(monthKey: string, locale: 'ar' | 'en' = 'ar'): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return monthKey;
  const d = new Date(Date.UTC(year, month - 1, 15));
  return d.toLocaleDateString(locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function listRecentMonths(count = 12, now: Date = new Date()): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

function isoMatchesMonth(iso: string | null | undefined, monthKey: string): boolean {
  if (!iso || typeof iso !== 'string') return false;
  return iso.trim().startsWith(monthKey);
}

function isMemberAssigned(task: Task, memberId: number): boolean {
  if (task.assigned_to === 'ALL') return true;
  if (Array.isArray(task.assigned_to)) {
    return task.assigned_to.map(String).includes(String(memberId));
  }
  return false;
}

export function buildMonthlyReport(
  members: readonly Member[],
  tasks: readonly Task[],
  notes: readonly Note[],
  monthKey: string,
  teamFilter?: { teamId: number; teamName: string; memberIds: readonly number[] } | null,
): MonthlyReportSummary {
  const allowedIds = teamFilter ? new Set(teamFilter.memberIds) : null;
  const scopedMembers = members.filter(
    (m) => m.work_status !== 'inactive' && (!allowedIds || allowedIds.has(m.id)),
  );

  const monthTasks = tasks.filter((t) => {
    if (t.title?.startsWith('[[WASLA_')) return false;
    if (isoMatchesMonth(t.created_at, monthKey)) return true;
    if (t.has_deadline && isoMatchesMonth(t.deadline_date, monthKey)) return true;
    return Object.values(t.tracking ?? {}).some((entry) => isoMatchesMonth(entry?.updated_at, monthKey));
  });

  const monthlyBonusByMember = new Map<number, number>();
  for (const n of notes) {
    if (!n.target_member_id) continue;
    const dateStr = n.date || n.created_at;
    if (!isoMatchesMonth(dateStr, monthKey)) continue;
    const pts = parseNoteBonus(n.text);
    if (pts !== 0) {
      monthlyBonusByMember.set(n.target_member_id, (monthlyBonusByMember.get(n.target_member_id) ?? 0) + pts);
    }
  }

  let totalAssignments = 0;
  let approvedAssignments = 0;
  let onTimeAssignments = 0;
  let totalMonthlyBonus = 0;

  const memberRows: MonthlyMemberRow[] = scopedMembers.map((member) => {
    let assignedTasks = 0;
    let approvedTasks = 0;
    let onTimeTasks = 0;

    for (const task of monthTasks) {
      if (!isMemberAssigned(task, member.id)) continue;
      assignedTasks++;
      const entry = task.tracking?.[String(member.id)];
      if (entry?.status === 'approved') {
        approvedTasks++;
        const deadlineAt = task.has_deadline ? parseDeadline(task.deadline_date) : null;
        const doneAt = entry.updated_at ? new Date(entry.updated_at) : null;
        if (!deadlineAt || !doneAt || doneAt.getTime() <= deadlineAt.getTime()) {
          onTimeTasks++;
        }
      }
    }

    const monthlyBonus = monthlyBonusByMember.get(member.id) ?? 0;
    const totalBonus = calculateBonus(notes as Note[], member.id);
    totalAssignments += assignedTasks;
    approvedAssignments += approvedTasks;
    onTimeAssignments += onTimeTasks;
    totalMonthlyBonus += monthlyBonus;

    return {
      id: member.id,
      fullName: member.full_name,
      email: member.email,
      phone: member.phone ?? null,
      assignedTasks,
      approvedTasks,
      onTimeTasks,
      onTimeRate: approvedTasks > 0 ? Math.round((onTimeTasks / approvedTasks) * 100) : 0,
      monthlyBonus,
      totalBonus,
      bonusInfinite: member.bonus_infinite === true,
      completionRank: member.completion_rank ?? 0,
    };
  });

  memberRows.sort((a, b) => {
    if (a.bonusInfinite !== b.bonusInfinite) return a.bonusInfinite ? -1 : 1;
    if (b.monthlyBonus !== a.monthlyBonus) return b.monthlyBonus - a.monthlyBonus;
    if (b.approvedTasks !== a.approvedTasks) return b.approvedTasks - a.approvedTasks;
    if (b.totalBonus !== a.totalBonus) return b.totalBonus - a.totalBonus;
    return b.completionRank - a.completionRank;
  });

  return {
    monthKey,
    teamName: teamFilter?.teamName ?? null,
    activeMembersCount: scopedMembers.length,
    tasksInMonth: monthTasks.length,
    totalAssignments,
    approvedAssignments,
    onTimeAssignments,
    completionRate: totalAssignments > 0 ? Math.round((approvedAssignments / totalAssignments) * 100) : 0,
    onTimeRate: approvedAssignments > 0 ? Math.round((onTimeAssignments / approvedAssignments) * 100) : 0,
    totalMonthlyBonus,
    topPerformers: memberRows.slice(0, 5),
    memberRows,
  };
}

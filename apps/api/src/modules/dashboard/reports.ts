import {
  addDays,
  ENQUIRY_STATUS_LABELS,
  istDate,
  LEAD_SOURCE_LABELS,
  PAYMENT_MODE_LABELS,
  REPORTS,
  SUBMISSION_STATUS_LABELS,
  type EnquiryStatus,
  type LeadSource,
  type PaymentMode,
  type ReportKey,
  type ReportQuery,
} from '@coaching/types';
import ExcelJS from 'exceljs';
import { and, asc, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  batches,
  courses,
  enquiries,
  enrollments,
  payments,
  receipts,
  students,
  users,
} from '../../db/schema';
import { badRequest, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService } from '../attendance/service';
import type { ExamsService } from '../exams/service';
import type { FeesService } from '../fees/service';
import type { HomeworkService } from '../homework/service';

type Cell = string | number | null;
interface Column {
  header: string;
  width?: number;
  /** rupees: paise shown as ₹; percent: a 0–100 number; date: YYYY-MM-DD shown as a date. */
  kind?: 'rupees' | 'percent' | 'date' | 'number';
}
export interface Sheet {
  name: string;
  columns: Column[];
  rows: Cell[][];
  /** Rupee columns get a total row when true. */
  totals?: boolean;
}

const OWNER = { id: 0, role: 'owner', canManage: true };
const rupees = (paise: number | null) => (paise === null ? null : paise / 100);

/**
 * Excel exports for the owner and their accountant. Each report is a workbook of one or more
 * sheets with a title row, frozen headers, filters and number formats.
 */
export class ReportsService {
  constructor(
    private readonly s: Services,
    private readonly admissions: AdmissionsService,
    private readonly fees: FeesService,
    private readonly attendance: AttendanceService,
    private readonly exams: ExamsService,
    private readonly homework: HomeworkService,
  ) {}

  private get db() {
    return this.s.db;
  }

  /** Default period: the month so far. */
  private period(q: ReportQuery) {
    const today = istDate(this.s.now());
    const to = q.to ?? today;
    const from = q.from ?? `${to.slice(0, 7)}-01`;
    if (Date.parse(to) - Date.parse(from) > 400 * 86_400_000)
      badRequest('Pick a period of about a year or less.');
    return { from, to };
  }

  async sheets(key: ReportKey, q: ReportQuery): Promise<{ title: string; sheets: Sheet[] }> {
    const info = REPORTS.find((r) => r.key === key);
    if (!info) notFound('Report');
    const build: Record<ReportKey, (q: ReportQuery) => Promise<Sheet[]>> = {
      students: (x) => this.studentsReport(x),
      collections: (x) => this.collectionsReport(x),
      dues: (x) => this.duesReport(x),
      attendance: (x) => this.attendanceReport(x),
      results: (x) => this.resultsReport(x),
      homework: (x) => this.homeworkReport(x),
      enquiries: (x) => this.enquiriesReport(x),
    };
    const sheets = await build[key](q);
    return { title: info.title, sheets };
  }

  async workbook(key: ReportKey, q: ReportQuery) {
    const { title, sheets } = await this.sheets(key, q);
    const institute = (await this.s.settings.get('institute')).name;
    const wb = new ExcelJS.Workbook();
    wb.creator = institute;
    wb.created = this.s.now();
    for (const sh of sheets) addSheet(wb, sh, `${institute} · ${title}${this.periodLabel(key, q)}`);
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const stamp = istDate(this.s.now());
    return { buffer, fileName: `${key}-${stamp}.xlsx` };
  }

  private periodLabel(key: ReportKey, q: ReportQuery) {
    const info = REPORTS.find((r) => r.key === key)!;
    if (!info.filters.includes('dates')) return ` · as on ${istDate(this.s.now())}`;
    const { from, to } = this.period(q);
    return ` · ${from} to ${to}`;
  }

  // ---------------- Reports ----------------

  private async studentsReport(q: ReportQuery): Promise<Sheet[]> {
    const rows: Cell[][] = [];
    for (let page = 1; ; page++) {
      const res = await this.admissions.listStudents({
        status: 'active',
        batchId: q.batchId,
        page,
        pageSize: 200,
      });
      for (const st of res.items) {
        rows.push([
          st.admissionNo,
          st.name,
          st.classLevel,
          st.batches.map((b) => b.name).join(', '),
          st.phone,
          st.primaryGuardian?.name ?? null,
          st.primaryGuardian?.phone ?? null,
          st.joinedOn,
        ]);
      }
      if (page * res.pageSize >= res.total) break;
    }
    return [
      {
        name: 'Students',
        columns: [
          { header: 'Admission no.', width: 14 },
          { header: 'Name', width: 26 },
          { header: 'Class', width: 8 },
          { header: 'Batches', width: 30 },
          { header: 'Student phone', width: 15 },
          { header: 'Parent', width: 22 },
          { header: 'Parent phone', width: 15 },
          { header: 'Joined on', kind: 'date' },
        ],
        rows,
      },
    ];
  }

  private async collectionsReport(q: ReportQuery): Promise<Sheet[]> {
    const { from, to } = this.period(q);
    const list = await this.db
      .select({
        p: payments,
        studentName: students.name,
        admissionNo: students.admissionNo,
        receiptNo: receipts.receiptNo,
        taxable: receipts.taxable,
        cgst: receipts.cgst,
        sgst: receipts.sgst,
        igst: receipts.igst,
        cancelled: receipts.cancelledAt,
        by: users.name,
      })
      .from(payments)
      .innerJoin(students, eq(students.id, payments.studentId))
      .leftJoin(receipts, eq(receipts.paymentId, payments.id))
      .leftJoin(users, eq(users.id, payments.receivedBy))
      .where(
        and(
          eq(payments.status, 'success'),
          gte(payments.receivedOn, from),
          lte(payments.receivedOn, to),
        ),
      )
      .orderBy(asc(payments.receivedOn), asc(payments.id));
    const summary = await this.fees.collectionReport(from, to);
    return [
      {
        name: 'Payments',
        totals: true,
        columns: [
          { header: 'Date', kind: 'date' },
          { header: 'Receipt no.', width: 18 },
          { header: 'Admission no.', width: 14 },
          { header: 'Student', width: 26 },
          { header: 'Mode', width: 14 },
          { header: 'Reference', width: 18 },
          { header: 'Taxable value', kind: 'rupees' },
          { header: 'CGST', kind: 'rupees' },
          { header: 'SGST', kind: 'rupees' },
          { header: 'IGST', kind: 'rupees' },
          { header: 'Amount', kind: 'rupees' },
          { header: 'Received by', width: 18 },
        ],
        rows: list.map((r) => [
          r.p.receivedOn,
          r.receiptNo ? `${r.receiptNo}${r.cancelled ? ' (cancelled)' : ''}` : null,
          r.admissionNo,
          r.studentName,
          PAYMENT_MODE_LABELS[r.p.mode as PaymentMode] ?? r.p.mode,
          r.p.reference,
          rupees(r.taxable),
          rupees(r.cgst),
          rupees(r.sgst),
          rupees(r.igst),
          rupees(r.p.amount),
          r.by,
        ]),
      },
      {
        name: 'Summary',
        columns: [
          { header: 'Item', width: 30 },
          { header: 'Amount', kind: 'rupees' },
        ],
        rows: [
          ['Collected', rupees(summary.collected)],
          ['Refunded', rupees(summary.refunded)],
          ['Net collections', rupees(summary.net)],
          ['Taxable value', rupees(summary.taxable)],
          ['GST', rupees(summary.gst)],
          ...summary.byMode.map((m): Cell[] => [
            `By ${PAYMENT_MODE_LABELS[m.mode as PaymentMode] ?? m.mode} (${m.count})`,
            rupees(m.amount),
          ]),
          ['Outstanding today', rupees(summary.outstanding)],
          ['Of which overdue', rupees(summary.overdue)],
        ],
      },
    ];
  }

  private async duesReport(q: ReportQuery): Promise<Sheet[]> {
    const rows = await this.fees.dues({ when: 'all', days: 120, batchId: q.batchId });
    return [
      {
        name: 'Dues',
        totals: true,
        columns: [
          { header: 'Due on', kind: 'date' },
          { header: 'Days overdue', kind: 'number' },
          { header: 'Admission no.', width: 14 },
          { header: 'Student', width: 26 },
          { header: 'Batches', width: 26 },
          { header: 'Instalment', width: 18 },
          { header: 'Balance', kind: 'rupees' },
          { header: 'Parent', width: 22 },
          { header: 'Parent phone', width: 15 },
        ],
        rows: rows.map((r) => [
          r.dueOn,
          r.daysOverdue,
          r.admissionNo,
          r.studentName,
          r.batches.join(', '),
          r.label,
          rupees(r.balance),
          r.guardianName,
          r.guardianPhone,
        ]),
      },
    ];
  }

  private async batchIds(q: ReportQuery) {
    if (q.batchId) return [q.batchId];
    const rows = await this.db
      .select({ id: batches.id })
      .from(batches)
      .where(eq(batches.isActive, true))
      .orderBy(asc(batches.name));
    return rows.map((r) => r.id);
  }

  private async attendanceReport(q: ReportQuery): Promise<Sheet[]> {
    const { from, to } = this.period(q);
    const rows: Cell[][] = [];
    for (const batchId of await this.batchIds(q)) {
      const rep = await this.attendance.report({ batchId, from, to });
      for (const r of rep.rows) {
        rows.push([
          rep.batchName,
          r.admissionNo,
          r.name,
          rep.sessions,
          r.present,
          r.late,
          r.absent,
          r.excused,
          r.percent,
        ]);
      }
    }
    return [
      {
        name: 'Attendance',
        columns: [
          { header: 'Batch', width: 22 },
          { header: 'Admission no.', width: 14 },
          { header: 'Student', width: 26 },
          { header: 'Classes held', kind: 'number' },
          { header: 'Present', kind: 'number' },
          { header: 'Late', kind: 'number' },
          { header: 'Absent', kind: 'number' },
          { header: 'On leave', kind: 'number' },
          { header: 'Attendance %', kind: 'percent' },
        ],
        rows,
      },
    ];
  }

  private async resultsReport(q: ReportQuery): Promise<Sheet[]> {
    const { from, to } = this.period(q);
    const list = await this.exams.listTests(
      { status: 'published', batchId: q.batchId, from, to },
      OWNER,
    );
    const sheets: Sheet[] = [];
    const used = new Set<string>();
    for (const t of [...list].reverse()) {
      const res = await this.exams.results(t.id, OWNER);
      let name = `${t.date} ${t.name}`.replace(/[*?:\\/[\]]/g, ' ').slice(0, 31);
      while (used.has(name)) name = `${name.slice(0, 28)} ${used.size}`;
      used.add(name);
      const subs = res.test.subjects;
      sheets.push({
        name,
        columns: [
          { header: 'Rank', kind: 'number' },
          { header: 'Admission no.', width: 14 },
          { header: 'Student', width: 26 },
          { header: 'Batch', width: 20 },
          ...subs.map((s) => ({
            header: `${s.subjectName} /${s.maxMarks}`,
            kind: 'number' as const,
          })),
          { header: 'Total', kind: 'number' },
          { header: '%', kind: 'percent' },
        ],
        rows: res.rows.map((r) => [
          r.absent ? 'Absent' : r.rank,
          r.admissionNo,
          r.name,
          r.batchName,
          ...subs.map((s) => r.subjects[s.subjectId]?.marks ?? null),
          r.total,
          r.percent,
        ]),
      });
    }
    if (!sheets.length)
      sheets.push({
        name: 'Results',
        columns: [{ header: 'No published tests in this period', width: 40 }],
        rows: [],
      });
    return sheets;
  }

  private async homeworkReport(q: ReportQuery): Promise<Sheet[]> {
    const { from, to } = this.period(q);
    const list = await this.homework.list({ batchId: q.batchId, from, to }, OWNER);
    const rows: Cell[][] = [];
    for (const h of [...list].reverse()) {
      const d = await this.homework.get(h.id);
      for (const sub of d.submissions) {
        if (q.batchId && !h.batches.some((b) => b.id === q.batchId)) continue;
        rows.push([
          h.assignedOn,
          h.dueDate,
          h.subjectName,
          h.title,
          sub.batchName,
          sub.admissionNo,
          sub.studentName,
          SUBMISSION_STATUS_LABELS[sub.status],
          sub.submittedAt ? istDate(new Date(sub.submittedAt)) : null,
          h.maxMarks === null
            ? sub.grade
            : sub.marks === null
              ? null
              : `${sub.marks}/${h.maxMarks}`,
          sub.remark,
        ]);
      }
    }
    return [
      {
        name: 'Homework',
        columns: [
          { header: 'Given on', kind: 'date' },
          { header: 'Due on', kind: 'date' },
          { header: 'Subject', width: 14 },
          { header: 'Homework', width: 30 },
          { header: 'Batch', width: 18 },
          { header: 'Admission no.', width: 14 },
          { header: 'Student', width: 24 },
          { header: 'Status', width: 16 },
          { header: 'Submitted on', kind: 'date' },
          { header: 'Grade or marks', width: 14 },
          { header: 'Remark', width: 30 },
        ],
        rows,
      },
    ];
  }

  private async enquiriesReport(q: ReportQuery): Promise<Sheet[]> {
    const { from, to } = this.period(q);
    const start = new Date(`${from}T00:00:00+05:30`);
    const end = new Date(`${addDays(to, 1)}T00:00:00+05:30`);
    const where: SQL[] = [gte(enquiries.createdAt, start), sql`${enquiries.createdAt} < ${end}`];
    const list = await this.db
      .select({ e: enquiries, course: courses.name, assigned: users.name })
      .from(enquiries)
      .leftJoin(courses, eq(courses.id, enquiries.courseId))
      .leftJoin(users, eq(users.id, enquiries.assignedTo))
      .where(and(...where))
      .orderBy(asc(enquiries.createdAt));
    const admitted = await this.admittedBatches(
      list.map((r) => r.e.studentId).filter((x): x is number => x !== null),
    );
    return [
      {
        name: 'Enquiries',
        columns: [
          { header: 'Date', kind: 'date' },
          { header: 'Student', width: 24 },
          { header: 'Parent', width: 22 },
          { header: 'Phone', width: 15 },
          { header: 'Class', width: 8 },
          { header: 'Course', width: 20 },
          { header: 'Source', width: 16 },
          { header: 'Status', width: 14 },
          { header: 'Lost reason', width: 24 },
          { header: 'Assigned to', width: 18 },
          { header: 'Next follow-up', kind: 'date' },
          { header: 'Admitted to', width: 22 },
        ],
        rows: list.map((r) => [
          istDate(r.e.createdAt),
          r.e.studentName,
          r.e.parentName,
          r.e.phone,
          r.e.classLevel,
          r.course,
          LEAD_SOURCE_LABELS[r.e.source as LeadSource] ?? r.e.source,
          ENQUIRY_STATUS_LABELS[r.e.status as EnquiryStatus] ?? r.e.status,
          r.e.lostReason,
          r.assigned,
          r.e.nextFollowUpOn,
          r.e.studentId ? (admitted.get(r.e.studentId) ?? null) : null,
        ]),
      },
    ];
  }

  private async admittedBatches(studentIds: number[]) {
    const map = new Map<number, string>();
    if (!studentIds.length) return map;
    const rows = await this.db
      .select({ studentId: enrollments.studentId, name: batches.name })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .where(inArray(enrollments.studentId, studentIds));
    for (const r of rows)
      map.set(r.studentId, map.has(r.studentId) ? `${map.get(r.studentId)}, ${r.name}` : r.name);
    return map;
  }
}

function addSheet(wb: ExcelJS.Workbook, sh: Sheet, title: string) {
  const ws = wb.addWorksheet(sh.name, {
    views: [{ state: 'frozen', ySplit: 2 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const width = Math.max(sh.columns.length, 1);
  ws.mergeCells(1, 1, 1, width);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { bold: true, size: 13 };
  ws.getRow(1).height = 22;

  const header = ws.getRow(2);
  sh.columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF334155' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
    ws.getColumn(i + 1).width =
      c.width ?? (c.kind === 'date' ? 12 : c.kind === 'rupees' ? 14 : c.kind ? 10 : 16);
  });
  header.height = 20;

  for (const r of sh.rows) {
    const row = ws.addRow(
      r.map((v, i) =>
        sh.columns[i]?.kind === 'date' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
          ? new Date(`${v}T00:00:00Z`)
          : v,
      ),
    );
    sh.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      if (c.kind === 'rupees') cell.numFmt = '"₹"#,##0.00';
      if (c.kind === 'percent') cell.numFmt = '0.0"%"';
      if (c.kind === 'date') cell.numFmt = 'dd-mmm-yyyy';
    });
  }

  if (sh.totals && sh.rows.length) {
    const first = 3;
    const last = 2 + sh.rows.length;
    const total = ws.addRow([]);
    total.getCell(1).value = 'Total';
    sh.columns.forEach((c, i) => {
      if (c.kind !== 'rupees') return;
      const col = ws.getColumn(i + 1).letter;
      const cell = total.getCell(i + 1);
      const sum = sh.rows.reduce(
        (s, r) => s + (typeof r[i] === 'number' ? (r[i] as number) : 0),
        0,
      );
      cell.value = {
        formula: `SUM(${col}${first}:${col}${last})`,
        result: Math.round(sum * 100) / 100,
      };
      cell.numFmt = '"₹"#,##0.00';
    });
    total.font = { bold: true };
  }
  if (sh.rows.length) {
    ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: sh.columns.length } };
  }
}

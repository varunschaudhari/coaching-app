import { z } from 'zod';
import { idSchema } from './common';
import { monthSchema } from './payroll';

/** Which centres a staff member works at. An empty list means every centre. */
export const staffCentresBodySchema = z.object({
  centreIds: z.array(idSchema).max(50),
});
export type StaffCentresBody = z.input<typeof staffCentresBodySchema>;

/** Narrows a list or a total to one centre; staff tied to centres only see theirs. */
export const centreScopeQuerySchema = z.object({
  centreId: idSchema.optional(),
});

export const centreOverviewQuerySchema = z.object({
  month: monthSchema.optional(),
});

export interface CentreOption {
  id: number;
  name: string;
  code: string;
}

/** The centres someone may pick. `all` is false for staff tied to particular centres. */
export interface MyCentres {
  items: CentreOption[];
  all: boolean;
}

export interface StaffCentres {
  userId: number;
  centreIds: number[];
}

export interface CentreFigures {
  activeStudents: number;
  newAdmissions: number;
  openEnquiries: number;
  newEnquiries: number;
  activeBatches: number;
  /** Paise received in the month, less refunds approved in it. */
  collected: number;
  /** Paise still to be paid on active fees, whatever their due date. */
  outstanding: number;
  /** Paise past their due date today. */
  overdue: number;
  /** Present or late out of all marks in the month, or null with no marks. */
  attendancePercent: number | null;
}

export interface CentreOverviewRow extends CentreFigures {
  centreId: number;
  name: string;
  code: string;
  isActive: boolean;
}

export interface CentreOverview {
  month: string;
  rows: CentreOverviewRow[];
  totals: CentreFigures;
}

/** Share of a total, rounded to one place, for the comparison bars. */
export function shareOf(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

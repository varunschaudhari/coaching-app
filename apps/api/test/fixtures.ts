import type { Batch } from '@coaching/types';
import type { ApiTestContext } from './db';

/**
 * A small institute: one centre with two rooms, the 2026-27 year, Physics and Chemistry,
 * a JEE course and one batch taught by Teacher Meera. Later module tests build on this.
 */
export async function seedAcademics(t: ApiTestContext) {
  const centre = await t.ok<{ id: number }>('owner', 'POST', '/centres', {
    name: 'Main centre',
    code: 'main',
  });
  const room1 = await t.ok<{ id: number }>('owner', 'POST', '/rooms', {
    centreId: centre.id,
    name: 'Room 1',
    capacity: 40,
  });
  const room2 = await t.ok<{ id: number }>('owner', 'POST', '/rooms', {
    centreId: centre.id,
    name: 'Room 2',
    capacity: 30,
  });
  const year = await t.ok<{ id: number }>('owner', 'POST', '/academic-years', {
    name: '2026-27',
    startsOn: '2026-04-01',
    endsOn: '2027-03-31',
    isCurrent: true,
  });
  const physics = await t.ok<{ id: number }>('owner', 'POST', '/subjects', {
    name: 'Physics',
    code: 'phy',
    color: '#2563eb',
  });
  const chemistry = await t.ok<{ id: number }>('owner', 'POST', '/subjects', {
    name: 'Chemistry',
    code: 'chem',
    color: '#16a34a',
  });
  const course = await t.ok<{ id: number }>('owner', 'POST', '/courses', {
    name: 'JEE Main two-year',
    code: 'jee2y',
    target: 'JEE Main',
    durationMonths: 24,
    subjectIds: [physics.id, chemistry.id],
  });
  const batch = await t.ok<Batch>('owner', 'POST', '/batches', {
    name: 'JEE 2028 Morning',
    code: 'jee28-m',
    courseId: course.id,
    centreId: centre.id,
    academicYearId: year.id,
    defaultRoomId: room1.id,
    startsOn: '2026-06-01',
    endsOn: '2027-03-31',
    capacity: 40,
    teachers: [{ subjectId: physics.id, teacherId: t.users.teacher.id }],
  });
  return { centre, room1, room2, year, physics, chemistry, course, batch };
}
export type AcademicsSeed = Awaited<ReturnType<typeof seedAcademics>>;

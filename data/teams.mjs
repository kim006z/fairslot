/*
 * Sample teams for Fairslot. All names and schedules are invented for the demo.
 * Availability blocks are in each member's own local time (day: 1=Mon .. 7=Sun).
 */

const weekdays = (start, end) => [1, 2, 3, 4, 5].map((day) => ({ day, start, end }));
const weekend = (start, end) => [6, 7].map((day) => ({ day, start, end }));
const days = (list, start, end) => list.map((day) => ({ day, start, end }));

export const TEAMS = [
  {
    id: 'capstone',
    name: 'CS capstone stand-up',
    lede: '4 members across 4 time zones · 4 weekly meetings in January 2027',
    weekStart: '2027-01-11T00:00:00Z',
    weeks: 4,
    durationMin: 60,
    stepMin: 30,
    members: [
      {
        id: 'mina', name: 'Mina', role: 'Frontend · Seoul', timeZone: 'Asia/Seoul',
        free: [...weekdays('05:00', '24:00'), ...weekend('07:00', '24:00')],
      },
      {
        id: 'jonas', name: 'Jonas', role: 'Backend · Berlin', timeZone: 'Europe/Berlin',
        free: [...weekdays('05:00', '23:00'), ...weekend('09:00', '23:00')],
      },
      {
        id: 'alex', name: 'Alex', role: 'Data · Toronto', timeZone: 'America/Toronto',
        free: [...weekdays('05:00', '24:00'), ...weekend('08:00', '24:00')],
      },
      {
        id: 'camila', name: 'Camila', role: 'Docs & QA · Halifax', timeZone: 'America/Halifax',
        free: [...weekdays('05:00', '24:00'), ...weekend('08:00', '24:00')],
      },
    ],
  },
  {
    id: 'reading',
    name: 'Reading circle (no full overlap)',
    lede: '3 members whose weekdays never line up — shows the fallback to best-effort slots',
    weekStart: '2027-01-11T00:00:00Z',
    weeks: 3,
    durationMin: 60,
    stepMin: 30,
    members: [
      {
        id: 'seo', name: 'Seo', role: 'Seoul', timeZone: 'Asia/Seoul',
        free: [...weekdays('09:00', '18:00'), ...weekend('09:00', '18:00')],
      },
      {
        id: 'drew', name: 'Drew', role: 'Chicago', timeZone: 'America/Chicago',
        free: [...weekdays('09:00', '17:00'), ...weekend('09:00', '17:00')],
      },
      {
        id: 'tane', name: 'Tane', role: 'Auckland', timeZone: 'Pacific/Auckland',
        free: [...weekdays('09:00', '18:00'), ...weekend('09:00', '18:00')],
      },
    ],
  },
];

export function teamById(id) {
  return TEAMS.find((t) => t.id === id) || TEAMS[0];
}

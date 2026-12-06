/**
 * Indian holidays HR can load into the calendar in one click, then edit.
 *
 * National: the three national holidays fall on fixed dates every year. Festival dates move with
 * the lunar calendar, so they come from the Government of India's list of gazetted holidays for
 * central government offices (DoPT), which is published each July for the next year. Add the
 * next year here when it's out. HR should still check the list against their state's own
 * notification, since states move some festival days.
 *
 * State: days a state observes on the same date every year (formation days and the like). A
 * state holiday applies to people whose work location is in that state.
 */

export const FIXED_NATIONAL: [md: string, name: string][] = [
  ['01-26', 'Republic Day'],
  ['08-15', 'Independence Day'],
  ['10-02', 'Gandhi Jayanti'],
];

/** Festival holidays from the DoPT gazetted list (central government offices). */
export const GAZETTED: Record<number, [date: string, name: string][]> = {
  2026: [
    ['2026-03-04', 'Holi'],
    ['2026-03-21', 'Id-ul-Fitr'],
    ['2026-03-26', 'Ram Navami'],
    ['2026-03-31', 'Mahavir Jayanti'],
    ['2026-04-03', 'Good Friday'],
    ['2026-05-01', 'Buddha Purnima'],
    ['2026-05-27', 'Id-ul-Zuha (Bakrid)'],
    ['2026-06-26', 'Muharram'],
    ['2026-08-26', 'Milad-un-Nabi'],
    ['2026-09-04', 'Janmashtami'],
    ['2026-10-20', 'Dussehra'],
    ['2026-11-08', 'Diwali'],
    ['2026-11-24', 'Guru Nanak Jayanti'],
    ['2026-12-25', 'Christmas'],
  ],
  2027: [
    ['2027-03-10', 'Id-ul-Fitr'],
    ['2027-03-23', 'Holi'],
    ['2027-03-26', 'Good Friday'],
    ['2027-04-15', 'Ram Navami'],
    ['2027-04-19', 'Mahavir Jayanti'],
    ['2027-05-17', 'Id-ul-Zuha (Bakrid)'],
    ['2027-05-20', 'Buddha Purnima'],
    ['2027-06-16', 'Muharram'],
    ['2027-08-25', 'Janmashtami'],
    ['2027-10-09', 'Dussehra'],
    ['2027-10-29', 'Diwali'],
    ['2027-11-14', 'Guru Nanak Jayanti'],
    ['2027-12-25', 'Christmas'],
  ],
};

/** Same-date-every-year state holidays, by state. */
export const STATE_FIXED: Record<string, [md: string, name: string][]> = {
  'Andhra Pradesh': [
    ['04-14', 'Dr B R Ambedkar Jayanti'],
    ['11-01', 'Andhra Pradesh Formation Day'],
  ],
  Assam: [['04-14', 'Bohag Bihu']],
  Bihar: [
    ['03-22', 'Bihar Diwas'],
    ['04-14', 'Dr B R Ambedkar Jayanti'],
  ],
  Goa: [['12-19', 'Goa Liberation Day']],
  Gujarat: [
    ['04-14', 'Dr B R Ambedkar Jayanti'],
    ['05-01', 'Gujarat Day'],
  ],
  Haryana: [['04-14', 'Dr B R Ambedkar Jayanti']],
  Jharkhand: [['11-15', 'Jharkhand Foundation Day']],
  Karnataka: [
    ['04-14', 'Dr B R Ambedkar Jayanti'],
    ['05-01', 'May Day'],
    ['11-01', 'Kannada Rajyotsava'],
  ],
  Kerala: [
    ['01-02', 'Mannam Jayanthi'],
    ['05-01', 'May Day'],
  ],
  'Madhya Pradesh': [['04-14', 'Dr B R Ambedkar Jayanti']],
  Maharashtra: [
    ['04-14', 'Dr B R Ambedkar Jayanti'],
    ['05-01', 'Maharashtra Day'],
  ],
  Odisha: [['04-01', 'Utkal Divas']],
  Punjab: [
    ['04-13', 'Vaisakhi'],
    ['04-14', 'Dr B R Ambedkar Jayanti'],
  ],
  Rajasthan: [['04-14', 'Dr B R Ambedkar Jayanti']],
  'Tamil Nadu': [
    ['01-15', 'Pongal'],
    ['01-16', 'Thiruvalluvar Day'],
    ['01-17', 'Uzhavar Thirunal'],
    ['04-14', 'Tamil New Year and Dr B R Ambedkar Jayanti'],
    ['05-01', 'May Day'],
  ],
  Telangana: [
    ['04-14', 'Dr B R Ambedkar Jayanti'],
    ['06-02', 'Telangana Formation Day'],
  ],
  'Uttar Pradesh': [['04-14', 'Dr B R Ambedkar Jayanti']],
  'West Bengal': [
    ['01-23', 'Netaji Subhas Chandra Bose Jayanti'],
    ['04-15', 'Bengali New Year'],
    ['05-01', 'May Day'],
  ],
};

export const STATES = Object.keys(STATE_FIXED);

export function nationalFor(year: number): { date: string; name: string }[] {
  return [
    ...FIXED_NATIONAL.map(([md, name]) => ({ date: `${year}-${md}`, name })),
    ...(GAZETTED[year] ?? []).map(([date, name]) => ({ date, name })),
  ].sort((a, b) => a.date.localeCompare(b.date));
}

export function stateFor(year: number, state: string) {
  const key = STATES.find((s) => s.toLowerCase() === state.trim().toLowerCase());
  return key
    ? (STATE_FIXED[key] ?? []).map(([md, name]) => ({ date: `${year}-${md}`, name, state: key }))
    : [];
}

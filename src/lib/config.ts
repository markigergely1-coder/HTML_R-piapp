/**
 * Konstansok — szinkronban a Python `modules/config.py`-vel.
 */

export const TOLERANCE = 500; // Ft, befizetés-egyezés tűréshatár

/** Fő tagnévlista (hardcodolt nevek az admin regisztrációhoz) — rendezve. */
export const MAIN_NAME_LIST: string[] = [
  'Anna Sengler',
  'Annamária Földváry',
  'Áron Szabó',
  'Baldan',
  'Boti',
  'Csanád Laczkó',
  'Csenge Domokos',
  'Detti Szabó',
  'Domokos Kadosa',
  'Dóri Békási',
  'Flóra',
  'Gergely Márki',
  'Kilyénfalvi Júlia',
  'Laci Márki',
  'László Márki',
  'Laura Piski',
  'Lea Plank',
  'Linda Antal',
  'Márki Jancsi',
  'Máté Lajer',
  'Máté Plank',
  'Nóri Sásdi',
  'Océane Olivier',
  'Pavicic Péter',
  'Tarzan',
].sort((a, b) => a.localeCompare(b, 'hu'));

/** Vendég-darabszám opciók (0-10). */
export const GUEST_COUNT_OPTIONS: string[] = Array.from({ length: 11 }, (_, i) => String(i));

export const MONTHS_HU = [
  'Január', 'Február', 'Március', 'Április', 'Május', 'Június',
  'Július', 'Augusztus', 'Szeptember', 'Október', 'November', 'December',
];

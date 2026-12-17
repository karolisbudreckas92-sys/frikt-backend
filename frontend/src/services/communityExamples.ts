/**
 * Example frikts for the "add your first Frikts" step after creating a community, picked by
 * what the group looks like from its name and description. They are only a starting point:
 * tapping one opens the composer with the text filled in, ready to edit.
 */
const SETS: { match: RegExp; items: string[] }[] = [
  {
    match: /\b(gym|fitness|crossfit|yoga|pilates|studio|sport|sports|club|swim|swimming|running|climbing|boxing|dance)\b/i,
    items: ['The squat rack is always taken at 6pm', 'Half the lockers never lock properly', 'Class times change and nobody tells us'],
  },
  {
    match: /\b(building|apartment|apartments|resident|residents|neighbou?r|neighbou?rs|neighbou?rhood|tenant|tenants|strata|block|street|suburb|estate|complex|housing)\b/i,
    items: ['The bins overflow every Sunday night', 'The lift is out of service again', 'Parcels sit in the lobby for days'],
  },
  {
    match: /\b(work|office|team|company|staff|startup|employee|employees|colleague|colleagues|department|hospital|shift|workplace)\b/i,
    items: ['Meetings that could have been a two-line message', 'Nobody knows who owns this process', 'The wifi drops in every video call'],
  },
  {
    match: /\b(school|class|classes|uni|university|college|student|students|course|campus|lecture|teacher|teachers|parents)\b/i,
    items: ['The wifi never works in the lecture hall', 'All the deadlines land in the same week', 'Nobody answers emails about marks'],
  },
  {
    match: /\b(cafe|restaurant|shop|store|customer|customers|clinic|salon|bar|pub|hotel|bakery|dentist|market)\b/i,
    items: ['The wait is always longer than they say', 'Booking an appointment online is a nightmare', 'Prices are never clear until you pay'],
  },
];

export function exampleFrikts(name: string, description?: string | null): string[] {
  const text = `${name || ''} ${description || ''}`;
  for (const set of SETS) {
    if (set.match.test(text)) return set.items;
  }
  const where = (name || '').trim() || 'here';
  return [
    'Something small that annoys me every single day',
    `One thing at ${where} that never gets fixed`,
    'Why is it so hard to get a straight answer here?',
  ].map((t) => t.slice(0, 200));
}

/**
 * Example frikts for the "add your first Frikts" step after creating a community, picked by
 * what the group looks like from its name and description (English or Spanish words). They are
 * only a starting point: tapping one opens the composer with the text filled in, ready to edit.
 * The examples are written in the community's language.
 */
import i18n, { currentLanguage, type Language } from '@/src/i18n';

// Keywords are matched without accents ("natación" -> "natacion")
const SETS = [
  {
    match: /\b(gym|fitness|crossfit|yoga|pilates|studio|sport|sports|club|swim|swimming|running|climbing|boxing|dance|gimnasio|estudio|deporte|deportes|natacion|piscina|escalada|boxeo|baile|entrenamiento|padel|futbol|baloncesto)\b/i,
    keys: ['examples.gym1', 'examples.gym2', 'examples.gym3'],
  },
  {
    match: /\b(building|apartment|apartments|resident|residents|neighbou?r|neighbou?rs|neighbou?rhood|tenant|tenants|strata|block|street|suburb|estate|complex|housing|edificio|apartamento|apartamentos|vecino|vecinos|vecindario|barrio|residencia|residentes|inquilino|inquilinos|calle|urbanizacion|bloque|portal|piso|pisos|condominio|colonia|fraccionamiento)\b/i,
    keys: ['examples.building1', 'examples.building2', 'examples.building3'],
  },
  {
    match: /\b(work|office|team|company|staff|startup|employee|employees|colleague|colleagues|department|hospital|shift|workplace|trabajo|oficina|equipo|empresa|plantilla|empleado|empleados|companero|companeros|departamento|turno)\b/i,
    keys: ['examples.work1', 'examples.work2', 'examples.work3'],
  },
  {
    match: /\b(school|class|classes|uni|university|college|student|students|course|campus|lecture|teacher|teachers|parents|escuela|colegio|clase|clases|universidad|facultad|estudiante|estudiantes|curso|profesor|profesores|padres|instituto|alumno|alumnos)\b/i,
    keys: ['examples.school1', 'examples.school2', 'examples.school3'],
  },
  {
    match: /\b(cafe|restaurant|shop|store|customer|customers|clinic|salon|bar|pub|hotel|bakery|dentist|market|cafeteria|restaurante|tienda|cliente|clientes|clinica|peluqueria|panaderia|dentista|mercado|comercio)\b/i,
    keys: ['examples.service1', 'examples.service2', 'examples.service3'],
  },
] as const;

const withoutAccents = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function exampleFrikts(name: string, description?: string | null, language?: Language | null): string[] {
  const lng = language || currentLanguage();
  const text = withoutAccents(`${name || ''} ${description || ''}`);
  for (const set of SETS) {
    if (set.match.test(text)) return set.keys.map((key) => i18n.t(key, { lng }));
  }
  const where = (name || '').trim() || i18n.t('examples.here', { lng });
  return [
    i18n.t('examples.generic1', { lng }),
    i18n.t('examples.generic2', { where, lng }),
    i18n.t('examples.generic3', { lng }),
  ].map((line) => line.slice(0, 200));
}

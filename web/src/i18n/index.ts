import { es, type Messages } from './es';

const catalogs: Record<string, Messages> = { es };

/** Idioma activo. Hoy solo español; preparado para nl, en y fr. */
export const t: Messages = catalogs.es!;

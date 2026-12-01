import { es, type Messages } from './es';
import { fr } from './fr';

const catalogs: Record<string, Messages> = { es, fr };

/** Idioma activo de la interfaz. */
export const t: Messages = catalogs.fr!;

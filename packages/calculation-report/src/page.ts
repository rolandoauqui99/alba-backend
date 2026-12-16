/** How the page of the report is set, as it starts, and what its header and footer can say. */
import type { PageBand, ReportPage } from './model.js';

/** The tone the report starts in: a navy, sober, that reads in black and white as a dark grey. */
export const DEFAULT_ACCENT = '#1F4E79';
/** The family the report falls back on, which the compiler always has. */
export const FALLBACK_FONT = 'Libertinus Serif';

export const DEFAULT_REPORT_PAGE: ReportPage = {
  paper: 'a4', margins: { left: 2.5, right: 2, top: 2.5, bottom: 2 }, accent: DEFAULT_ACCENT,
  fonts: { body: { family: FALLBACK_FONT, size: 10.5 }, headings: { family: FALLBACK_FONT, size: 16 }, sections: { family: FALLBACK_FONT, size: 13 }, tables: { family: FALLBACK_FONT, size: 8.5 } },
  plans: 'auto',
  header: { left: '{logo} {proyecto}', center: '', right: 'Memoria de cálculo estructural' },
  footer: { left: '{responsable}', center: '', right: 'Página {página} de {páginas}' },
  rules: true,
};

const HEX = /^#[0-9a-f]{6}$/i;
/** The tone given, when it is a colour; the one it starts in otherwise. */
export const accentColor = (accent: string): string => HEX.test(accent) ? accent : DEFAULT_ACCENT;
/** The tints of the tone: what the tables and boxes are filled with. */
export function accentTints(accent: string): { header: string; stripe: string; line: string } {
  const color = accentColor(accent), channels = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  const mix = (amount: number) => `#${channels.map((channel) => Math.round(channel + (255 - channel) * amount).toString(16).padStart(2, '0')).join('')}`;
  return { header: mix(0.84), stripe: mix(0.95), line: mix(0.6) };
}
/** The family the figures write their text in, the report's own, the fallback after it. */
export const svgFontFamily = (family: string): string => [...new Set([family, FALLBACK_FONT])].map((own) => `'${own.replace(/['"<>&]/g, '')}'`).join(', ');

/** The fields a slot of the header or the footer can take, as the engineer writes them: {campo}, with or without accents. */
export const PAGE_FIELDS = [
  { field: 'proyecto', label: 'Proyecto' }, { field: 'propietario', label: 'Propietario' }, { field: 'ubicacion', label: 'Ubicación' },
  { field: 'responsable', label: 'Responsable' }, { field: 'fecha', label: 'Fecha' }, { field: 'capitulo', label: 'Capítulo actual' },
  { field: 'pagina', label: 'Página' }, { field: 'paginas', label: 'Total de páginas' }, { field: 'logo', label: 'Logo' },
] as const;
export type PageField = (typeof PAGE_FIELDS)[number]['field'];
const KNOWN = new Set<string>(PAGE_FIELDS.map((item) => item.field));
const plain = (name: string) => name.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

/** What a slot says: text as it is, and the fields it names, each a name the template fills. */
export type SlotToken = { text: string } | { field: PageField };
/** A slot read: {campo} a field where it is one the template knows, as text where it is not. */
export function slotTokens(template: string): SlotToken[] {
  return template.split(/\{([^}]*)\}/).flatMap((part, index): SlotToken[] => {
    if (index % 2 === 0) return part ? [{ text: part }] : [];
    const name = plain(part);
    return KNOWN.has(name) ? [{ field: name as PageField }] : [{ text: `{${part}}` }];
  });
}
export const bandTokens = ({ left, center, right }: PageBand) => ({ left: slotTokens(left), center: slotTokens(center), right: slotTokens(right) });

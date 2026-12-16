/** For Node only: where the static template of the report is, to be compiled with the files of a report beside it. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The template's path, in the package, next to its compiled code. */
export const REPORT_TEMPLATE_PATH = fileURLToPath(new URL('../template/report.typ', import.meta.url));

let cached: string | undefined;
/** The template's text, read once. */
export const reportTemplate = (): string => (cached ??= readFileSync(REPORT_TEMPLATE_PATH, 'utf8'));

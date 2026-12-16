import { CsiColorAdapter, type ColorInput } from '@app-alba/colors';

/** Compatibility alias; shared value objects and the CSI strategy resolve all colors. */
export type EtabsColor = ColorInput | number;
const adapter = new CsiColorAdapter();
export function toEtabsColor(value: EtabsColor): number { return adapter.resolve(value); }

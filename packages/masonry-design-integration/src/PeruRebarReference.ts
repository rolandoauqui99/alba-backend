/** Published nominal areas, not rounded metric substitutes for inch-designated products. */
export const PERU_REBAR_REFERENCE = {
  source:
    "https://acerosarequipa.com/sites/default/files/fichas/2026-10/HT_Fierro_Corrugado_Binorma%20F171_04_JUL%2026_compressed.pdf",
  revision: "AA-F171-04-JUL26",
  sizes: [
    { id: "6 mm", diameterMm: 6, areaMm2: 28 },
    { id: "8 mm", diameterMm: 8, areaMm2: 50.27 },
    { id: '3/8"', diameterMm: 9.525, areaMm2: 71 },
    { id: "12 mm", diameterMm: 12, areaMm2: 113 },
    { id: '1/2"', diameterMm: 12.7, areaMm2: 129 },
    { id: '5/8"', diameterMm: 15.875, areaMm2: 199 },
    { id: '3/4"', diameterMm: 19.05, areaMm2: 284 },
    { id: '7/8"', diameterMm: 22.225, areaMm2: 387 },
    { id: '1"', diameterMm: 25.4, areaMm2: 510 },
  ],
} as const;

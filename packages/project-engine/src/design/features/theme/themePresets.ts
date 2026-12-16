import type { ThemeDefinition } from './themeRegistry.js';

/** Themes ready to use besides light and dark: each one only data, registered like any other. */
export const THEME_PRESETS: readonly ThemeDefinition[] = [
  {
    id: 'high-contrast-light', label: 'Alto contraste claro', scheme: 'light',
    tokens: {
      bg: '#ffffff', surface: '#ffffff', 'surface-2': '#f0f0f0', text: '#000000', muted: '#3a3a3a', border: '#5c5c5c', 'border-strong': '#000000',
      accent: '#0037a5', 'accent-soft': '#cfdcff', pass: '#006b1f', fail: '#b00000', warn: '#7a4f00', stale: '#5a2ca0', negative: '#d00000',
      x: '#0037a5', y: '#a33a00', canvas: '#ffffff', slab: '#e2e2e2',
      viewer: '#ffffff', selection: '#0037a5', 'selection-analytical': '#b0007a', uncovered: '#9a9a9a',
    },
  },
  {
    id: 'high-contrast-dark', label: 'Alto contraste oscuro', scheme: 'dark',
    tokens: {
      bg: '#000000', surface: '#0a0a0a', 'surface-2': '#1a1a1a', text: '#ffffff', muted: '#d0d0d0', border: '#8a8a8a', 'border-strong': '#ffffff',
      accent: '#4fc3ff', 'accent-soft': '#0b3550', pass: '#3dff7a', fail: '#ff5c5c', warn: '#ffd400', stale: '#c9a3ff', negative: '#ff3b5c',
      x: '#4fc3ff', y: '#ffa24f', canvas: '#000000', slab: '#262626',
      viewer: '#000000', selection: '#ffd400', 'selection-analytical': '#ff4fd8', uncovered: '#5a5a5a',
    },
  },
  {
    id: 'sepia', label: 'Sepia', scheme: 'light',
    tokens: {
      bg: '#ece3d0', surface: '#f8f1e3', 'surface-2': '#f1e8d6', text: '#3b2f22', muted: '#7a6a55', border: '#d8cbb2', 'border-strong': '#bfae90',
      accent: '#8a5a2b', 'accent-soft': '#ead8c0', pass: '#4c7a34', fail: '#a8382a', warn: '#9a6a00', stale: '#7a5a9a', negative: '#c4302b',
      x: '#3f6a8a', y: '#a8552a', canvas: '#fbf6ec', slab: '#e6dcc8',
      viewer: '#f8f1e3', selection: '#8a5a2b', 'selection-analytical': '#b0306e', uncovered: '#cdbfa6',
    },
  },
  {
    id: 'paper', label: 'Papel', scheme: 'light',
    tokens: {
      bg: '#f3f2ee', surface: '#fdfdfb', 'surface-2': '#f7f6f2', text: '#24221e', muted: '#6e6a62', border: '#dddad2', 'border-strong': '#c2beb4',
      accent: '#c0502b', 'accent-soft': '#f5ddd2', pass: '#3a7d44', fail: '#b8342a', warn: '#a06c00', stale: '#6c5ab8', negative: '#d92b3a',
      x: '#2f6aa8', y: '#c0502b', canvas: '#fefefc', slab: '#ebe8e0',
      viewer: '#fdfdfb', selection: '#c0502b', 'selection-analytical': '#b02a8a', uncovered: '#cfccc4',
    },
  },
  {
    id: 'slate', label: 'Pizarra', scheme: 'light',
    tokens: {
      bg: '#e4e9ee', surface: '#f7f9fb', 'surface-2': '#edf1f5', text: '#1b2733', muted: '#5d6b79', border: '#cbd4dd', 'border-strong': '#a9b6c3',
      accent: '#0f6e8c', 'accent-soft': '#d2e8ef', pass: '#2a7a52', fail: '#b83a32', warn: '#9c6b00', stale: '#6a55b0', negative: '#d8283c',
      x: '#0f6e8c', y: '#b05a2a', canvas: '#f9fbfc', slab: '#dfe6ed',
      viewer: '#f4f7f9', selection: '#0f6e8c', 'selection-analytical': '#c02a90', uncovered: '#b9c4ce',
    },
  },
  {
    id: 'graphite', label: 'Grafito', scheme: 'dark',
    tokens: {
      bg: '#1b1b1b', surface: '#252525', 'surface-2': '#2d2d2d', text: '#e6e6e6', muted: '#a0a0a0', border: '#3a3a3a', 'border-strong': '#525252',
      accent: '#e0a040', 'accent-soft': '#45361f', pass: '#6cc287', fail: '#f06a5e', warn: '#e8c050', stale: '#b096e8', negative: '#ff5a67',
      x: '#68a8e8', y: '#e0a040', canvas: '#1e1e1e', slab: '#2f2f2f',
      viewer: '#202020', selection: '#e0a040', 'selection-analytical': '#e060c0', uncovered: '#4a4a4a',
    },
  },
  {
    id: 'midnight', label: 'Medianoche', scheme: 'dark',
    tokens: {
      bg: '#0d1424', surface: '#141d30', 'surface-2': '#1a2438', text: '#dde6f5', muted: '#8d9ab3', border: '#27334b', 'border-strong': '#3a4864',
      accent: '#5b9cff', 'accent-soft': '#1d3156', pass: '#4fd18b', fail: '#ff6b6b', warn: '#f2c14e', stale: '#a98bff', negative: '#ff4d6a',
      x: '#5b9cff', y: '#ff9a5b', canvas: '#0f1728', slab: '#1e2a42',
      viewer: '#0f1728', selection: '#f2c14e', 'selection-analytical': '#ff5fd2', uncovered: '#34405a',
    },
  },
  {
    id: 'forest', label: 'Bosque', scheme: 'dark',
    tokens: {
      bg: '#131a16', surface: '#1a231e', 'surface-2': '#202b25', text: '#e1ebe4', muted: '#93a69a', border: '#2e3c34', 'border-strong': '#435549',
      accent: '#6cc28e', 'accent-soft': '#22392c', pass: '#7fd69a', fail: '#ef6f5f', warn: '#e3bd55', stale: '#a993dd', negative: '#ff5c6a',
      x: '#6aa8d8', y: '#e39462', canvas: '#151d18', slab: '#243028',
      viewer: '#151d18', selection: '#e3bd55', 'selection-analytical': '#e86ac8', uncovered: '#3a4a40',
    },
  },
  {
    id: 'arctic', label: 'Ártico', scheme: 'dark',
    tokens: {
      bg: '#2b303b', surface: '#323845', 'surface-2': '#3a4150', text: '#eceff4', muted: '#a8b0bf', border: '#454d5d', 'border-strong': '#5a6476',
      accent: '#88c0d0', 'accent-soft': '#3b5361', pass: '#a3be8c', fail: '#d77a82', warn: '#ebcb8b', stale: '#b48ead', negative: '#e0606c',
      x: '#81a1c1', y: '#d08770', canvas: '#2e3440', slab: '#3b4252',
      viewer: '#2e3440', selection: '#ebcb8b', 'selection-analytical': '#d68fc8', uncovered: '#4c566a',
    },
  },
  {
    id: 'blueprint', label: 'Cianotipo', scheme: 'dark',
    tokens: {
      bg: '#0b2a4a', surface: '#0f3459', 'surface-2': '#123c66', text: '#e8f2ff', muted: '#9fbcdc', border: '#24527e', 'border-strong': '#3a6c9c',
      accent: '#7fd4ff', 'accent-soft': '#1a4f7a', pass: '#7ee0a0', fail: '#ff8a7a', warn: '#ffd86b', stale: '#c4a8ff', negative: '#ff6b81',
      x: '#7fd4ff', y: '#ffb07a', canvas: '#0d3157', slab: '#1a4570',
      viewer: '#0d3157', selection: '#ffd86b', 'selection-analytical': '#ff8ae0', uncovered: '#2f5a85',
    },
  },
];

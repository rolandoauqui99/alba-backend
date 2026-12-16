import { table9Strengths } from './materials.js';
import { withE070MasonryElasticity, materialUsage, MATERIAL_ELEMENTS, OBJECT_MATERIAL_KINDS, type MaterialCatalog, type MaterialDefinition, type MaterialElement, type MaterialKind } from '@app-alba/structural-core/materials/MaterialCatalog';

const PREFIX: Readonly<Record<MaterialKind, string>> = { concrete: 'CONC', steel: 'ACERO', masonry: 'ALB', generic: 'MAT' };

function nextId(catalog: MaterialCatalog, kind: MaterialKind): string {
  const used = new Set(catalog.materials.map((material) => material.id));
  for (let index = 1; ; index += 1) {
    const id = `${PREFIX[kind]}-${index}`;
    if (!used.has(id)) return id;
  }
}

/** Mechanical input is explicit; new masonry uses Table 9 strengths and E.070-derived E. */
export function createMaterial(catalog: MaterialCatalog, kind: MaterialKind, unit?: Extract<MaterialDefinition, { kind: 'masonry' }>['unit']): MaterialCatalog {
  const id = nextId(catalog, kind);
  const base = { id, name: id, elasticModulus: 0, poissonRatio: 0, specificWeight: 0 };
  let material: MaterialDefinition;
  switch (kind) {
    case 'concrete': material = { ...base, kind, compressiveStrength: 0 }; break;
    case 'steel': material = { ...base, kind, yieldStrength: 0 }; break;
    case 'masonry':
      if (!unit) throw new Error('Una albañilería requiere su unidad E.070.');
      // Normative mode: the strengths are those of Table 9 for the unit, stated by the code.
      material = withE070MasonryElasticity({ ...base, kind, unit, strengthSource: 'table', ...table9Strengths(unit) });
      break;
    case 'generic': material = { ...base, kind }; break;
  }
  return { ...catalog, materials: [...catalog.materials, material] };
}

export function duplicateMaterial(catalog: MaterialCatalog, id: string): MaterialCatalog {
  const source = catalog.materials.find((material) => material.id === id);
  if (!source) throw new Error(`Material desconocido: ${id}.`);
  const copyId = nextId(catalog, source.kind);
  return { ...catalog, materials: [...catalog.materials, { ...source, id: copyId, name: `${source.name} (copia)` }] };
}

export function updateMaterial(catalog: MaterialCatalog, id: string, material: MaterialDefinition): MaterialCatalog {
  if (material.id !== id && catalog.materials.some((item) => item.id === material.id)) throw new Error(`El ID ${material.id} ya existe.`);
  if(material.kind==='masonry' && material.elasticModulusSource==='e070')material=withE070MasonryElasticity(material);
  // A renamed id keeps its assignments: elements reference the material, not a copy.
  const assignments = Object.fromEntries(Object.entries(catalog.assignments).map(([element, value]) => [element, value === id ? material.id : value])) as MaterialCatalog['assignments'];
  const elements = catalog.elements && Object.fromEntries(Object.entries(catalog.elements).map(([handle, value]) => [handle, value === id ? material.id : value]));
  return { materials: catalog.materials.map((item) => item.id === id ? material : item), assignments, ...(elements ? { elements } : {}) };
}

/** Referenced materials are kept; `otherUsage` lists references held outside the catalog (coatings). */
export function removeMaterial(catalog: MaterialCatalog, id: string, otherUsage: readonly string[] = []): MaterialCatalog {
  // Objects with a material of their own (placas, frame members) hold it too.
  const objects = Object.values(catalog.elements ?? {}).filter((value) => value === id).length;
  const usage = [...materialUsage(catalog, id).map((element) => MATERIAL_ELEMENTS[element].label), ...(objects ? [`${objects} objeto(s) con material propio`] : []), ...otherUsage];
  if (usage.length) throw new Error(`En uso: ${usage.join(', ')}.`);
  return { ...catalog, materials: catalog.materials.filter((material) => material.id !== id) };
}

/**
 * Gives objects of a group a material of their own, or (without an id) returns them to the group's. Only the kinds
 * OBJECT_MATERIAL_KINDS admits; the catalog keeps no entry for an object that takes its group's material.
 */
export function assignObjectMaterial(catalog: MaterialCatalog, element: MaterialElement, handles: readonly string[], id: string | undefined): MaterialCatalog {
  if (id !== undefined) {
    const material = catalog.materials.find((item) => item.id === id);
    if (!material) throw new Error(`Material desconocido: ${id}.`);
    if (!(OBJECT_MATERIAL_KINDS[element] ?? []).includes(material.kind)) throw new Error(`${material.name} no es compatible con ${MATERIAL_ELEMENTS[element].label}.`);
  }
  const elements = { ...catalog.elements };
  for (const handle of handles) if (id === undefined) delete elements[handle]; else elements[handle] = id;
  const { elements: _previous, ...rest } = catalog;
  return Object.keys(elements).length ? { ...rest, elements } : rest;
}

export function assignMaterial(catalog: MaterialCatalog, element: MaterialElement, id: string): MaterialCatalog {
  const material = catalog.materials.find((item) => item.id === id);
  if (!material) throw new Error(`Material desconocido: ${id}.`);
  if (!(MATERIAL_ELEMENTS[element].kinds as readonly MaterialKind[]).includes(material.kind)) throw new Error(`${material.name} no es compatible con ${MATERIAL_ELEMENTS[element].label}.`);
  return { ...catalog, assignments: { ...catalog.assignments, [element]: id } };
}

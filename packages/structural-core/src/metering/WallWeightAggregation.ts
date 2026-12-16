import { compareWallTags, type BuildingWeightResult, type FloorMassContribution, type TributaryAnalysisResult } from '@app-alba/analysis-core';

/** An owner of weight: a wall, or a frame member (Pórticos), which carries its own weight and, a beam, its slab cells. */
export interface MeteringSupport { handle: string; tag: string; length: number; thickness: number; category: 'Muros X' | 'Muros Y' | 'Dinteles' | 'Pórticos' }
export const weightComponentNames = { wall: 'Muro', plaster: 'Tarrajeo', 'bond-beam': 'Solera', lintel: 'Dintel', sill: 'Alfeizar', slab: 'Losa', 'live-load': 'Carga viva participante', 'area-load': 'Partida por area', frame: 'Pórtico', opening: 'Abertura', stair: 'Escalera' } as const;
export function compareMeteringSupports(a: Pick<MeteringSupport, 'category' | 'tag'>, b: Pick<MeteringSupport, 'category' | 'tag'>): number {
  const rank = { 'Muros X': 0, 'Muros Y': 1, Dinteles: 2, 'Pórticos': 3 };
  return rank[a.category] - rank[b.category] || compareWallTags(a.tag, b.tag);
}

/** Contributions already carry their wall owner and physical centroid; reporting does not relocate loads. */
export function aggregateWallWeights(mass: BuildingWeightResult, tributary: TributaryAnalysisResult, supports: readonly MeteringSupport[]) {
  if (supports.some(s => s.category === 'Dinteles')) throw new Error('El metrado requiere solamente muros propietarios.');
  return mass.levels.flatMap(level => {
    const rows = supports.map(support => ({ ...support, levelId: level.id, height: level.effectiveVerticalHeight,
      planArea: 0, tributaryArea: 0, wallVolume: 0, plasterVolume: 0, soleraVolume: 0, lintelVolume: 0, slabVolume: 0,
      soleraArea: 0, lintelArea: 0, sillArea: 0, lintelLength: 0, sillLength: 0,
      wallSpecificWeight: 0, plasterSpecificWeight: 0, concreteSpecificWeight: 0,
      wallWeight: 0, plasterWeight: 0, soleraWeight: 0, lintelWeight: 0, sillWeight: 0, slabWeight: 0,
      slabLoadPerArea: 0, liveLoadPerArea: 0, liveLoadFactor: level.result.liveLoadFactor, liveWeight: 0,
      additional: new Map<string, number>(), total: 0, momentX: 0, momentY: 0 }));
    const byHandle = new Map(rows.map(row => [row.handle, row]));
    for (const item of level.result.contributions) {
      const row = byHandle.get(item.sourceHandle);
      if (!row) throw new Error(`No existe el muro propietario del peso ${item.sourceTag ?? item.sourceHandle}.`);
      row.total += item.weight; row.momentX += item.weight * item.centroid.x; row.momentY += item.weight * item.centroid.y;
      switch (item.kind) {
        // A stair's dead load, by its name, as a load by area is: what it is and how much, apart.
        case 'area-load': case 'stair': row.additional.set(item.itemName!, (row.additional.get(item.itemName!) ?? 0) + item.weight); break;
        case 'wall': row.planArea = item.planArea; row.wallVolume += item.volume ?? 0; row.wallWeight += item.weight; row.wallSpecificWeight = item.specificWeight ?? 0; break;
        case 'plaster': row.plasterVolume += item.volume ?? 0; row.plasterWeight += item.weight; row.plasterSpecificWeight = item.specificWeight ?? 0; break;
        case 'bond-beam': row.soleraArea += item.planArea; row.soleraVolume += item.volume ?? 0; row.soleraWeight += item.weight; row.concreteSpecificWeight = item.specificWeight ?? 0; break;
        case 'lintel': row.lintelLength += item.planLength ?? 0; row.lintelArea += item.planArea; row.lintelVolume += item.volume ?? 0; row.lintelWeight += item.weight; row.concreteSpecificWeight = item.specificWeight ?? 0; break;
        case 'sill': row.sillLength += item.planLength ?? 0; row.sillArea += item.planArea; row.sillWeight += item.weight; break;
        case 'slab': row.slabVolume += item.volume ?? 0; row.slabWeight += item.weight; row.concreteSpecificWeight = item.specificWeight ?? 0; break;
        case 'live-load': row.liveWeight += item.weight; row.liveLoadPerArea = item.loadPerArea ?? 0; break;
      }
    }
    for (const cell of tributary.slabs.flatMap(slab => slab.cells)) {
      const row = byHandle.get(cell.supportHandle);
      if (!row) throw new Error(`El area tributaria ${cell.supportTag ?? cell.supportHandle} no pertenece a un muro.`);
      row.tributaryArea += cell.area;
    }
    for (const row of rows) row.slabLoadPerArea = row.tributaryArea > 0 ? row.slabWeight / row.tributaryArea : 0;
    const total = rows.reduce((sum, row) => sum + row.total, 0);
    if (Math.abs(total - level.result.totalWeight) > Math.max(1e-6, level.result.totalWeight * 1e-6)) throw new Error(`El metrado por muro no conserva el peso del nivel ${level.id}.`);
    return rows.sort(compareMeteringSupports);
  });
}

import {wallFaces,coatingFaceParts} from './WallFaceGeometry.js';
import type { FloorMassContribution, TaggedFloorGeometry, WallCoatingItem } from './types.js';

/** A coatable element with its plan metrics and the face it exposes on one side. */
export interface CoatingHost {
    element: TaggedFloorGeometry;
    kind: 'wall' | 'sill';
    centroid: { x: number; y: number };
    planArea: number;
    gyrationRadiusSquared: number;
    faceLength: number;
    faceHeight: number;
}

/**
 * Coating weight per element: (faces · L · h + Σ adjustments) · thickness · specific weight.
 * Adjustments add uncovered-by-geometry faces (e.g. confinement columns) or deduct openings
 * and uncoated zones; they apply once per wall. Pure: geometry is measured by the caller.
 */
export function wallCoatingContributions(hosts: readonly CoatingHost[], items: readonly WallCoatingItem[]): FloorMassContribution[] {
    const contributions: FloorMassContribution[] = [];
    for (const item of items.filter(candidate => candidate.enabled !== false)) {
        validate(item);
        const identity = (host: CoatingHost) => host.element.sourceHandle ?? host.element.geometry.handle;
        const tagOf = (host: CoatingHost) => host.element.owner?.tag ?? host.element.tag ?? '';
        const selected = hosts.filter(host => (host.kind === 'wall' || item.includeSills === true)
            // Category filters select walls; a coated sill follows its own inclusion flag.
            && (host.kind === 'sill' || !item.targets?.categories || (host.element.category !== undefined && host.element.category !== 'lintel'
                && (item.targets.categories as readonly string[]).includes(host.element.category)))
            && (!item.targets?.tags || item.targets.tags.includes(tagOf(host))));
        for(const selection of [...item.faceSelections??[],...item.faceExclusions??[]])if(!selected.some(host=>identity(host)===selection.handle))throw new Error(`${item.name}: muro asignado ausente o excluido (${selection.handle}).`);
        if(item.faceSelections&&item.areaAdjustments?.some(a=>a.area!==0))throw new Error('Las caras explícitas requieren geometría para los descuentos; no admiten ajustes de área sin posición.');
        const adjustments = new Map<string, number>();
        for (const adjustment of item.areaAdjustments ?? []) {
            if (!Number.isFinite(adjustment.area)) throw new RangeError(`${item.name}: area adjustment of ${adjustment.tag} must be finite.`);
            if (!selected.some(host => host.kind === 'wall' && tagOf(host) === adjustment.tag)) throw new Error(`${item.name}: unknown or excluded wall ${adjustment.tag}.`);
            adjustments.set(adjustment.tag, (adjustments.get(adjustment.tag) ?? 0) + adjustment.area);
        }
        for (const host of selected) {
            const tag = tagOf(host);
            const excluded=item.faceExclusions?.find(s=>s.handle===identity(host));
            if(item.faceSelections||excluded){
                const handle=host.element.owner?.handle??host.element.geometry.handle;
                const selection=item.faceSelections?.find(s=>s.handle===identity(host));
                if(item.faceSelections&&!selection)continue;
                if(excluded&&item.faces===1&&excluded.faces.length!==2)throw new Error(`${item.name}: define la ubicación de la cara anterior.`);
                const faces=wallFaces(host.element.geometry.points).filter(f=>selection?selection.faces.includes(f.id):!excluded!.faces.includes(f.id));
                const length=faces.reduce((sum,f)=>sum+f.segments.reduce((s,e)=>s+e.length,0),0);
                const adjustment=host.kind==='wall'?adjustments.get(tag)??0:0;adjustments.delete(tag);
                const netArea=length*host.faceHeight+adjustment;
                if(netArea<0)throw new Error(`${item.name}: área revestida negativa.`);
                for(const face of faces)for(const part of coatingFaceParts(face,item.thickness)){
                    const area=length>0?netArea*part.length/length:0,volume=area*item.thickness;
                    contributions.push({kind:'plaster',itemName:item.name,sourceHandle:handle,sourceTag:host.element.owner?.tag??host.element.tag,
                        coatingFace:face.id,centroid:part.centroid,planArea:part.length*item.thickness,gyrationRadiusSquared:part.gyrationRadiusSquared,
                        volume,specificWeight:item.specificWeight,weight:volume*item.specificWeight,
                        calculation:{formula:'area_cara * espesor * peso_especifico',factors:[{name:'area_cara',value:area,dimension:'area'},{name:'espesor',value:item.thickness,dimension:'length'},{name:'peso_especifico',value:item.specificWeight,dimension:'specificWeight'}]}});
                }
                continue;
            }
            const adjustment = host.kind === 'wall' ? adjustments.get(tag) ?? 0 : 0;
            // Adjustments belong to the wall, not to each split piece of it.
            adjustments.delete(tag);
            const area = item.faces * host.faceLength * host.faceHeight + adjustment;
            if (area < -1e-9) throw new RangeError(`${item.name}: net coated area of ${tag || host.element.geometry.handle} is negative.`);
            const volume = Math.max(0, area) * item.thickness;
            contributions.push({
                kind: 'plaster',
                itemName: item.name,
                sourceHandle: host.element.owner?.handle ?? host.element.geometry.handle,
                sourceTag: host.element.owner?.tag ?? host.element.tag,
                centroid: host.centroid,
                planArea: host.planArea,
                gyrationRadiusSquared: host.gyrationRadiusSquared,
                volume,
                specificWeight: item.specificWeight,
                weight: volume * item.specificWeight,
                calculation: {
                    formula: '(caras * longitud * altura + ajuste) * espesor * peso_especifico',
                    factors: [
                        { name: 'caras', value: item.faces, dimension: 'dimensionless' },
                        { name: 'longitud', value: host.faceLength, dimension: 'length' },
                        { name: host.kind === 'sill' ? 'altura_alfeizar' : 'altura_tributaria', value: host.faceHeight, dimension: 'length' },
                        { name: 'ajuste', value: adjustment, dimension: 'area' },
                        { name: 'espesor', value: item.thickness, dimension: 'length' },
                        { name: 'peso_especifico', value: item.specificWeight, dimension: 'specificWeight' },
                    ],
                },
            });
        }
    }
    return contributions;
}

function validate(item: WallCoatingItem): void {
    if (!item.name.trim()) throw new Error('Each wall coating needs a name.');
    if (!(item.thickness > 0) || !Number.isFinite(item.thickness)) throw new RangeError(`${item.name}: thickness must be positive.`);
    if (!(item.specificWeight > 0) || !Number.isFinite(item.specificWeight)) throw new RangeError(`${item.name}: specific weight must be positive.`);
    for(const selection of item.faceSelections??[]){
        if(!selection.handle||!selection.faces.length||new Set(selection.faces).size!==selection.faces.length||selection.faces.some(face=>face!=='positive'&&face!=='negative'))throw new Error(`${item.name}: selección de caras inválida.`);
    }
    if(new Set(item.faceSelections?.map(s=>s.handle)).size!==(item.faceSelections?.length??0))throw new Error('Asignación de muro duplicada.');
    if (item.faces !== 1 && item.faces !== 2) throw new RangeError(`${item.name}: faces must be 1 or 2.`);
}

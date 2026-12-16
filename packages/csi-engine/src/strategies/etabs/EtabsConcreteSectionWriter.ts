import { eMatType, type EtabsClient } from 'csi-ts';

export interface EtabsReinforcementOptions {
  /** Omit to use a rebar material already present in ETABS after NewBlank. */
  material?: string;
  barSize?: string;
  tieSize?: string;
  /** Lengths in metres; these are editable initial section settings, not designed reinforcement. */
  beamCover?: number;
  columnCover?: number;
  tieSpacing?: number;
}

/** Native concrete rectangles and their explicit Beam/Column rebar designation. */
export class EtabsConcreteSectionWriter {
  private catalog?: { material: string; bar: string; tie: string };
  constructor(private readonly client: EtabsClient, private readonly options: EtabsReinforcementOptions = {}) { }

  async define(name: string, material: string, width: number, depth: number, color: number, notes: string, type: 'beam' | 'column') {
    if (!this.catalog) {
      const materials = await this.client.propMaterial.getNameList(eMatType.Rebar);
      const sizes = await this.client.propRebar.getNameList();
      const steel = this.options.material ?? materials.myName[0];
      const bar = this.options.barSize ?? (sizes.myName.includes('#4') ? '#4' : sizes.myName[0]);
      const tie = this.options.tieSize ?? (sizes.myName.includes('#3') ? '#3' : sizes.myName[0]);
      if (!steel || !materials.myName.includes(steel) || !bar || !tie || !sizes.myName.includes(bar) || !sizes.myName.includes(tie)) {
        throw new Error('ETABS requires an existing rebar material and valid bar/tie sizes for concrete sections.');
      }
      this.catalog = { material: steel, bar, tie };
    }
    const cover = type === 'beam' ? this.options.beamCover ?? 0.04 : this.options.columnCover ?? 0.025;
    const spacing = this.options.tieSpacing ?? 0.1;
    if (!(cover > 0 && cover < depth / 2 && (type === 'beam' || cover < width / 2)) || !(spacing > 0) || !Number.isFinite(spacing)) {
      throw new Error(`Invalid reinforcement cover/spacing for section ${name}.`);
    }
    await this.client.propFrame.setRectangle(name, material, depth, width, color, notes);
    const rebar = this.catalog;
    if (type === 'beam') {
      await this.client.propFrame.setRebarBeam(name, rebar.material, rebar.material, cover, cover, 0, 0, 0, 0);
    } else {
      await this.client.propFrame.setRebarColumn(name, rebar.material, rebar.material,
        1, 1, cover, 0, 2, 2, rebar.bar, rebar.tie, spacing, 2, 2, true);
    }
    const assigned = await this.client.propFrame.getTypeRebar(name);
    if (assigned.myType !== (type === 'beam' ? 2 : 1)) throw new Error(`ETABS did not assign ${type} reinforcement to ${name}.`);
  }
}

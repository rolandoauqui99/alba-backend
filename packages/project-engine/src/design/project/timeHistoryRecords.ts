import { parseRecordFile, type GroundMotionPair } from '@app-alba/structural-core/seismic/timeHistory/GroundMotion';

/** A run as it is named on screen. */
export const timeHistoryRunLabel = (run: { pairId: string; orientation: 'recorded' | 'rotated' }) => `${run.pairId} ${run.orientation === 'recorded' ? 'como se registró' : 'girado 90°'}`;

/**
 * The pairs of the files chosen, one each (the APP ALBA record format), with ids R1, R2… not yet taken. All or
 * none: a file that cannot be read leaves the list as it was.
 */
export function pairsFromFiles(files: readonly { name: string; text: string }[], existing: readonly GroundMotionPair[]): GroundMotionPair[] {
  const taken = new Set(existing.map((pair) => pair.id));
  return files.map((file) => {
    const pair = parseRecordFile(file.text, file.name);
    let index = 1;
    while (taken.has(`R${index}`)) index++;
    taken.add(`R${index}`);
    return { id: `R${index}`, ...pair };
  });
}

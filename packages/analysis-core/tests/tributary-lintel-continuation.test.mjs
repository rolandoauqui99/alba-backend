import assert from 'node:assert/strict';
import test from 'node:test';
import { TributaryAreaService } from '../dist/analysis/tributary/TributaryAreaService.js';

const polygon = (handle, points) => ({ handle, type: 'Polyline', closed: true, area: 0, length: 0, points: points.map(([x, y]) => ({ x, y, z: 0 })) });
const rectangle = (id, x0, y0, x1, y1) => polygon(id, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
const support = (geometry, kind) => ({ geometry, kind });
const inside = (ring, x, y) => { let hit = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) hit = !hit; } return hit; };
const ownerAt = (cells, x, y) => cells.find((cell) => inside(cell.polygon, x, y))?.supportHandle;

// A panel 2 × 3 m: on its left a wall V above and a lintel D continuing it down to the wall H across the bottom.
const slab = rectangle('S', 0, 0, 2, 3);
const supports = [
    support(rectangle('V', -.13, 1.5, 0, 3.13), 'wall-y'),
    support(rectangle('D', -.13, 0, 0, 1.5), 'lintel'),
    support(rectangle('H', -.13, -.13, 2.13, 0), 'wall-x'),
    support(rectangle('R', 2, 0, 2.13, 3), 'wall-y'),
    support(rectangle('T', -.13, 3, 2.13, 3.13), 'wall-x'),
];
const analyze = (slabBehavior) => TributaryAreaService.analyzeGeometry({ slabs: [slab], supports, warnings: [] }, { contactTolerance: .02, slabBehavior }).slabs[0];

for (const behavior of [{ type: 'bidirectional' }, { type: 'unidirectional', spanDirection: 'x', thickness: .2 }]) {
    test(`${behavior.type}: a lintel keeps its bisector: each half goes to the wall at its end that bears on the panel`, () => {
        const result = analyze(behavior);
        assert.ok(Math.abs(result.assignedArea - result.slabArea) < 1e-6, 'no area without an owner');
        assert.ok(result.cells.every((cell) => cell.supportHandle !== 'D'), 'only walls receive area');
        // Split at its middle: the high half is the wall's above, the low half the wall's along the bottom.
        assert.equal(ownerAt(result.cells, .05, .3), 'H');
        assert.equal(ownerAt(result.cells, .05, 1.2), 'V');
        // The wall across the lintel's end keeps what lies along its own long face.
        assert.equal(ownerAt(result.cells, 1, .05), behavior.type === 'bidirectional' ? 'H' : ownerAt(result.cells, 1, .05));
    });
}

// The panel of the picture: right of a lintel D that continues the wall V above, over a lintel E that continues walls
// W and X, which reach this panel only at its lower corners, and left of the wall R.
test('a lintel whose walls reach the panel only at a corner gives it no area, nor a diagonal from that corner', () => {
    const panel = rectangle('S', 0, 0, 3, 3);
    const around = [
        support(rectangle('V', -.13, 1.5, 0, 3.13), 'wall-y'),
        support(rectangle('D', -.13, 0, 0, 1.5), 'lintel'),
        support(rectangle('E', 0, -.13, 3, 0), 'lintel'),
        support(rectangle('W', -2, -.13, -.13, 0), 'wall-x'),
        support(rectangle('X', 3.13, -.13, 5, 0), 'wall-x'),
        support(rectangle('R', 3, -.13, 3.13, 3), 'wall-y'),
        support(rectangle('T', -.13, 3, 3.13, 3.13), 'wall-x'),
    ];
    for (const slabBehavior of [{ type: 'bidirectional' }, { type: 'unidirectional', spanDirection: 'x', thickness: .2 }]) {
        const result = TributaryAreaService.analyzeGeometry({ slabs: [panel], supports: around, warnings: [] }, { contactTolerance: .02, slabBehavior }).slabs[0];
        assert.ok(Math.abs(result.assignedArea - result.slabArea) < 1e-6, 'no area without an owner');
        assert.ok(!result.cells.some((cell) => ['W', 'X', 'D', 'E'].includes(cell.supportHandle)), `${slabBehavior.type}: only walls bearing on the panel`);
        assert.equal(ownerAt(result.cells, .3, .05), 'V', 'the corner over the lintel is the wall\'s above, with no diagonal from the corner');
        assert.equal(ownerAt(result.cells, 2.7, .05), 'R', 'the wall on the right keeps what lies along its own face');
    }
});

// The panel of M6X and D10 above, D12 and M4Y on the right: two lintels meeting at a corner whose wall, above, reaches
// the panel only there. The longer, D10, keeps its split, and its half at that corner is the wall's along the shorter.
test('at a corner with no wall bearing, the longer lintel keeps its split and gives that half to the wall along the shorter', () => {
    const panel = rectangle('S', 0, 0, 4, 2);
    const around = [
        support(rectangle('M6X', 0, 2, 2.5, 2.13), 'wall-x'),
        support(rectangle('D10', 2.5, 2, 4.13, 2.13), 'lintel'),
        support(rectangle('A', 4, 2.13, 4.13, 4), 'wall-y'),
        support(rectangle('D12', 4, 1, 4.13, 2), 'lintel'),
        support(rectangle('M4Y', 4, -.13, 4.13, 1), 'wall-y'),
        support(rectangle('M1Y', -.13, -.13, 0, 2.13), 'wall-y'),
        support(rectangle('M8X', 0, -.13, 4, 0), 'wall-x'),
    ];
    const result = TributaryAreaService.analyzeGeometry({ slabs: [panel], supports: around, warnings: [] }, { contactTolerance: .02, slabBehavior: { type: 'bidirectional' } }).slabs[0];
    assert.ok(Math.abs(result.assignedArea - result.slabArea) < 1e-6, 'no area without an owner');
    assert.ok(!result.cells.some((cell) => ['A', 'D10', 'D12'].includes(cell.supportHandle)), 'only walls bearing on the panel');
    assert.equal(ownerAt(result.cells, 3.15, 1.95), 'M6X', 'left of the split of D10');
    assert.equal(ownerAt(result.cells, 3.35, 1.95), 'M4Y', 'right of the split of D10');
    assert.equal(ownerAt(result.cells, 3.95, 1.9), 'M4Y', 'D12 is whole the wall\'s it goes on from');
});

// The panel right of D13: the lintel ends at a column where M11X, on the other side, meets it across its end; below the
// column the wall B goes on along the same line. The half at the column is B's, and D13 keeps its split.
test('a half whose wall meets the lintel across its end, off the panel, goes to the wall past the column on its line', () => {
    const panel = rectangle('S', 0, 0, 3, 3);
    const around = [
        support(rectangle('D13', -.13, 1.6, 0, 3), 'lintel'),
        support(rectangle('M11X', -3, 1.4, -.13, 1.6), 'wall-x'),
        support(rectangle('B', -.13, -.13, 0, 1.4), 'wall-y'),
        support(rectangle('T', -.13, 3, 3.13, 3.13), 'wall-x'),
        support(rectangle('R', 3, -.13, 3.13, 3), 'wall-y'),
        support(rectangle('Q', 0, -.13, 3, 0), 'wall-x'),
    ];
    for (const slabBehavior of [{ type: 'bidirectional' }, { type: 'unidirectional', spanDirection: 'x', thickness: .2 }]) {
        const result = TributaryAreaService.analyzeGeometry({ slabs: [panel], supports: around, warnings: [] }, { contactTolerance: .02, slabBehavior }).slabs[0];
        assert.ok(Math.abs(result.assignedArea - result.slabArea) < 1e-6, 'no area without an owner');
        assert.ok(!result.cells.some((cell) => ['M11X', 'D13'].includes(cell.supportHandle)), `${slabBehavior.type}: only walls bearing on the panel`);
        assert.equal(ownerAt(result.cells, .05, 2.2), 'B', `${slabBehavior.type}: below the split of D13`);
        assert.equal(ownerAt(result.cells, .05, 2.4), 'T', `${slabBehavior.type}: above the split of D13`);
    }
});

// The top of the panel of D3 and D4: between them the end of the wall N, which meets the panel only through its
// thickness. D3 goes on from P, but the area by N rests on the lintels, not on P's face: N takes both halves there, and
// each lintel keeps its split.
test('two lintels meeting at the end of a wall give it their halves there, though one goes on from another wall', () => {
    const panel = rectangle('S', 0, 0, 3, 3);
    const around = [
        support(rectangle('P', 0, 3, .5, 3.13), 'wall-x'),
        support(rectangle('D3', .5, 3, 1.6, 3.13), 'lintel'),
        support(rectangle('N', 1.6, 3, 1.7, 5), 'wall-y'),
        support(rectangle('D4', 1.7, 3, 3, 3.13), 'lintel'),
        support(rectangle('R', 3, -.13, 3.13, 3.13), 'wall-y'),
        support(rectangle('L', -.13, -.13, 0, 3.13), 'wall-y'),
        support(rectangle('Q', 0, -.13, 3, 0), 'wall-x'),
    ];
    const result = TributaryAreaService.analyzeGeometry({ slabs: [panel], supports: around, warnings: [] }, { contactTolerance: .02, slabBehavior: { type: 'bidirectional' } }).slabs[0];
    assert.ok(Math.abs(result.assignedArea - result.slabArea) < 1e-6, 'no area without an owner');
    assert.ok(!result.cells.some((cell) => ['D3', 'D4'].includes(cell.supportHandle)), 'only walls bearing on the panel');
    assert.equal(ownerAt(result.cells, .9, 2.95), 'P', 'left of the split of D3');
    assert.equal(ownerAt(result.cells, 1.2, 2.95), 'N', 'right of the split of D3');
    assert.equal(ownerAt(result.cells, 2.25, 2.95), 'N', 'left of the split of D4');
    assert.equal(ownerAt(result.cells, 2.45, 2.95), 'R', 'right of the split of D4');
});

// The edge of 82D and 82E: two lintels on one line, apart across a column where the wall O, from the other side, ends.
// No wall along the line takes their halves at the column: O takes them through its thickness, each lintel keeping its
// split, and nothing is cut at the column.
test('two lintels apart across the end of a wall give it their halves there through its thickness', () => {
    const panel = rectangle('S', 0, 0, 2, 6);
    const around = [
        support(rectangle('M14Y', 2, -.13, 2.13, 1.5), 'wall-y'),
        support(rectangle('82E', 2, 1.5, 2.13, 3), 'lintel'),
        support(rectangle('O', 2.13, 3, 5, 3.13), 'wall-x'),
        support(rectangle('82D', 2, 3.13, 2.13, 4.6), 'lintel'),
        support(rectangle('U', 2, 4.6, 2.13, 6.13), 'wall-y'),
        support(rectangle('L', -.13, -.13, 0, 6.13), 'wall-y'),
        support(rectangle('T', 0, 6, 2, 6.13), 'wall-x'),
        support(rectangle('Q', 0, -.13, 2, 0), 'wall-x'),
    ];
    const result = TributaryAreaService.analyzeGeometry({ slabs: [panel], supports: around, warnings: [] }, { contactTolerance: .02, slabBehavior: { type: 'bidirectional' } }).slabs[0];
    assert.ok(Math.abs(result.assignedArea - result.slabArea) < 1e-6, 'no area without an owner');
    assert.equal(ownerAt(result.cells, 1.95, 4.3), 'U', 'above the split of 82D');
    assert.equal(ownerAt(result.cells, 1.95, 3.5), 'O', 'below the split of 82D');
    assert.equal(ownerAt(result.cells, 1.95, 2.6), 'O', 'above the split of 82E');
    assert.equal(ownerAt(result.cells, 1.95, 1.9), 'M14Y', 'below the split of 82E');
});

// Panel L9: its edge runs through the lintel D5, between its faces, farther from either than the contact tolerance.
// The lintel still bears on that edge: it keeps its split, and no line is drawn from where the edge steps.
test('a lintel the panel edge runs through bears on it and keeps its split', () => {
    const panel = polygon('S', [[0, 0], [2, 0], [2, 2.9], [1.1, 2.9], [1.1, 3], [0, 3]]);
    const around = [
        support(rectangle('D5', 0, 2.894, 1, 3.13), 'lintel'),
        support(rectangle('N', 1, 3, 1.1, 5), 'wall-y'),
        support(rectangle('W', 1.1, 2.9, 2, 3.13), 'wall-x'),
        support(rectangle('L', -.13, -.13, 0, 3.13), 'wall-y'),
        support(rectangle('R', 2, -.13, 2.13, 2.9), 'wall-y'),
        support(rectangle('Q', 0, -.13, 2, 0), 'wall-x'),
    ];
    const result = TributaryAreaService.analyzeGeometry({ slabs: [panel], supports: around, warnings: [] }, { contactTolerance: .02, slabBehavior: { type: 'bidirectional' } }).slabs[0];
    assert.ok(Math.abs(result.assignedArea - result.slabArea) < 1e-6, 'no area without an owner');
    assert.equal(ownerAt(result.cells, .75, 2.97), 'W', 'right of the split of D5, the wall D5 goes on to');
});

// Panel L13: a notch into the column at the foot of D13 makes it re-entrant, and its parts are parted by a cut along
// that column. The cut is no wall: the half of D13 at the column is the wall's past it, and no line leaves the column.
test('in a re-entrant panel the cut at a column takes no lintel half, and the half goes to the wall past it', () => {
    const panel = polygon('S', [[.11, 0], [3, 0], [3, 3], [.11, 3], [.11, 1.63], [0, 1.63], [0, 1.5], [.11, 1.5]]);
    const around = [
        support(rectangle('B', 0, -.13, .11, 1.5), 'wall-y'),
        support(rectangle('M11X', -3, 1.5, 0, 1.63), 'wall-x'),
        support(rectangle('D13', 0, 1.63, .11, 2.6), 'lintel'),
        support(rectangle('U', 0, 2.6, .11, 3.13), 'wall-y'),
        support(rectangle('T', .11, 3, 3.13, 3.13), 'wall-x'),
        support(rectangle('R', 3, -.13, 3.13, 3), 'wall-y'),
        support(rectangle('Q', .11, -.13, 3, 0), 'wall-x'),
    ];
    const result = TributaryAreaService.analyzeGeometry({ slabs: [panel], supports: around, warnings: [] }, { contactTolerance: .02, slabBehavior: { type: 'bidirectional' } }).slabs[0];
    assert.ok(Math.abs(result.assignedArea - result.slabArea) < 1e-6, 'no area without an owner');
    assert.equal(ownerAt(result.cells, .2, 1.6), 'B', 'beside the column');
    assert.equal(ownerAt(result.cells, .2, 1.95), 'B', 'below the split of D13');
    assert.equal(ownerAt(result.cells, .2, 2.3), 'U', 'above the split of D13');
});

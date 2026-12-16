import test from 'node:test';
import assert from 'node:assert/strict';
import { MatchPropertiesService } from '../dist/index.js';

const entity = (properties) => ({ ref: { kind: 'object', id: 'x' }, label: 'x', properties });
const number = (key, value, extra = {}) => ({ key, label: key, type: 'number', value, editable: true, matchable: true, ...extra });

test('a target takes the matchable values it can take and lacks, and nothing else', () => {
  const service = new MatchPropertiesService();
  const source = entity([number('thickness', .15), number('length', 4, { matchable: false }), number('height', 2.4), { key: 'layer', label: 'Capa', type: 'choice', value: 'B', editable: true, matchable: true, options: [{ value: 'A', label: 'A' }, { value: 'B', label: 'B' }] }]);
  const target = entity([number('thickness', .13), number('length', 3), number('height', 2.4), { key: 'layer', label: 'Capa', type: 'choice', value: 'A', editable: true, matchable: true, options: [{ value: 'A', label: 'A' }] }]);
  assert.deepEqual(service.patch(source, target), { thickness: .15 }, 'not its length, not what it has already, not a layer it cannot be on');
  assert.deepEqual(service.patch(source, target, ['height']), {}, 'only the keys asked');
  assert.deepEqual(service.offered(source).map((property) => property.key), ['thickness', 'height', 'layer']);
});

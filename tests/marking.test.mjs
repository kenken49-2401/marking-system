import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { indexRubrics, itemKey, restoreSelection, tally } from '../marking.mjs';
import { addResult } from '../study-atlas.mjs';

test('every year and subject has a cited, 60-point rubric', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  const rubrics = indexRubrics(data);
  assert.equal(rubrics.size, 54);
  for (const rubric of rubrics.values()) {
    for (const question of rubric.questions) {
      assert.equal(question.items.reduce((sum, item) => sum + item.points, 0), 20);
      const points = new Set(question.items.map(item => item.points));
      if (rubric.subject === 'chemistry') assert.ok(!points.has(1) || !points.has(4));
      const groups = Map.groupBy(question.items, item => item.section);
      const sparsePhysics = rubric.subject === 'physics' && question.items.length === 4;
      for (const items of groups.values()) {
        const scores = items.map(item => item.points);
        assert.ok(Math.max(...scores) <= (sparsePhysics ? 6 : 4));
        assert.ok(Math.max(...scores) - Math.min(...scores) <= (sparsePhysics ? 2 : 1));
      }
    }
    const none = tally(rubric, new Map());
    assert.equal(none.score, 0);
    assert.equal(none.marked, 0);
    const one = rubric.questions[0].items[0];
    assert.equal(tally(rubric, new Map([[itemKey(0, one.label), true]])).score, one.points);
    const picked = new Map(rubric.questions.flatMap((question, index) => question.items.map(item => [itemKey(index, item.label), true])));
    const all = tally(rubric, picked);
    assert.equal(all.score, 60);
    assert.equal(all.marked, all.count);
  }
});

test('restores correct and partial drafts and computes separate counts', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  const rubric = indexRubrics(data).get('2005:physics');
  const previous = new Map([[itemKey(1, 'Ⅰ'), true], [itemKey(1, 'Ⅳ'), 2], [itemKey(1, 'Ⅱ'), 0.5]]);
  const restored = restoreSelection(rubric, previous);
  assert.deepEqual(restored, new Map([[itemKey(1, 'Ⅰ'), true], [itemKey(1, 'Ⅳ'), 2]]));
  const result = tally(rubric, restored);
  assert.equal(result.score, 7);
  assert.equal(result.questions[1].items.at(-1).score, 2);
  assert.equal(result.marked, 1);
  assert.equal(result.partial, 1);
  const { record } = addResult({ scores: [] }, result, '2026-11-29', () => 'fixture');
  assert.equal(record.questions[1].selfscore, 7);
  assert.deepEqual(record.questions[1].subparts.at(-1), { name: 'Ⅳ', max: 4, score: 2 });
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { indexRubrics, itemKey, tally } from '../marking.mjs';

test('every year and subject has a cited, 60-point rubric', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  const rubrics = indexRubrics(data);
  assert.equal(rubrics.size, 54);
  for (const rubric of rubrics.values()) {
    const none = tally(rubric, new Set());
    assert.equal(none.score, 0);
    assert.equal(none.marked, 0);
    const one = rubric.questions[0].items[0];
    assert.equal(tally(rubric, new Set([itemKey(0, one.label)])).score, one.points);
    const picked = new Set(rubric.questions.flatMap((question, index) => question.items.map(item => itemKey(index, item.label))));
    const all = tally(rubric, picked);
    assert.equal(all.score, 60);
    assert.equal(all.marked, all.count);
  }
});

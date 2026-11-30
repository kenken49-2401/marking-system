import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { indexRubrics, itemKey, restoreSelection, tally } from '../marking.mjs';
import { addResult } from '../study-atlas.mjs';

test('admission averages retain separate subject and total scales and attributed sources', async () => {
  const { subjects, totals } = JSON.parse(await readFile(new URL('../data/admission-averages.json', import.meta.url), 'utf8'));
  const checkSource = ({ name, url }) => {
    assert.ok(name.trim());
    assert.equal(new URL(url).protocol, 'https:');
  };
  for (const { physics, chemistry, source } of Object.values(subjects)) {
    checkSource(source);
    for (const scores of [physics, chemistry]) {
      assert.equal(scores.length, 3);
      assert.ok(scores.every(score => Number.isFinite(score) && score > 0 && score <= 60));
    }
  }
  checkSource(totals.source);
  checkSource(totals.official.source);
  assert.equal(Object.keys(totals.years).length, 26);
  for (const scores of Object.values(totals.years)) {
    assert.equal(scores.length, 3);
    assert.ok(scores.every(score => Number.isFinite(score) && score > 60 && score <= 550));
  }
  assert.deepEqual(subjects[2019].chemistry, [38.5, 37.2, 42.6]);
  assert.deepEqual(totals.years[2026], [332.1105, 326.4965, 377.7881]);
});

test('every year and subject has a cited, 60-point rubric', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  const rubrics = indexRubrics(data);
  assert.equal(rubrics.size, 54);
  for (const rubric of rubrics.values()) {
    for (const question of rubric.questions) {
      assert.equal(question.items.reduce((sum, item) => sum + item.points, 0), 20);
      for (const item of question.items) {
        if (item.points >= 5) assert.ok(item.weightNote?.trim(), rubric.year + ' ' + rubric.subject + ' ' + question.label + ' ' + item.label);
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

test('2019 mechanics reflects the single projection and the eight answer fields', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  const rubric = indexRubrics(data).get('2019:physics');
  const question = rubric.questions[0];
  assert.equal(question.items.find(item => item.label === 'Ⅱ(1)').points, 1);
  assert.equal(question.items.find(item => item.label === 'Ⅱ(2)').points, 6);
  const previous = new Map([[itemKey(0, 'Ⅱ(1)'), true], [itemKey(0, 'Ⅱ(2)'), 3], [itemKey(0, 'Ⅰ(1)'), 0.5]]);
  const restored = restoreSelection(rubric, previous);
  assert.deepEqual(restored, new Map([[itemKey(0, 'Ⅱ(1)'), true], [itemKey(0, 'Ⅱ(2)'), 3]]));
  const result = tally(rubric, restored, [18, null, 9.5]);
  assert.equal(result.score, 4);
  assert.equal(result.marked, 1);
  assert.equal(result.partial, 1);
  const { record } = addResult({ scores: [] }, result, '2026-11-29', () => 'fixture');
  assert.deepEqual(record.questions.map(question => question.minutes), [18, undefined, undefined]);
  assert.equal(record.questions[0].selfscore, 4);
  assert.deepEqual(record.questions[0].subparts.find(item => item.name === 'Ⅱ(2)'), { name: 'Ⅱ(2)', max: 6, score: 3 });
});

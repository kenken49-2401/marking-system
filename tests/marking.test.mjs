import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { indexRubrics, importEnglishDraft, importMathDraft, isScience, itemKey, restoreSelection, tally } from '../marking.mjs';
import { addPaperResult, addResult } from '../study-atlas.mjs';

test('admission averages retain separate subject and total scales and attributed sources', async () => {
  const { subjects, totals, mathAndEnglish } = JSON.parse(await readFile(new URL('../data/admission-averages.json', import.meta.url), 'utf8'));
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
  for (const entries of Object.values(mathAndEnglish)) {
    for (const [subject, { source, scores, groups }] of Object.entries(entries)) {
      checkSource(source);
      assert.equal(scores.length, subject === 'math' ? 3 : groups.length);
      assert.ok(scores.every(score => Number.isFinite(score) && score > 0 && score <= 120));
    }
  }
});

test('every science subject and year has a cited, 60-point rubric', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  const rubrics = indexRubrics(data);
  const science = [...rubrics.values()].filter(rubric => isScience(rubric.subject));
  assert.equal(science.length, 54);
  for (const rubric of science) {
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

test('2000–2025 math and English support scoring and both Study Atlas destinations', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  const rubrics = indexRubrics(data);
  for (const subject of ['math', 'english']) {
    const exams = [...rubrics.values()].filter(rubric => rubric.subject === subject);
    assert.deepEqual(exams.map(rubric => rubric.year).sort((a, b) => a - b),
      Array.from({ length: 26 }, (_, index) => 2000 + index));
    for (const rubric of exams) {
      const picked = new Map(rubric.questions.flatMap((question, index) =>
        question.items.map(item => [itemKey(index, item.label), true])));
      const full = tally(rubric, picked);
      assert.equal(full.score, 120);
      assert.equal(full.marked, full.count);
      if (subject === 'math') {
        assert.deepEqual(full.questions.map(question => question.max), [20, 20, 20, 20, 20, 20]);
      }
      const regular = addResult({ scores: [] }, full, '2026-12-02', () => 'exam').record;
      const paper = addPaperResult({ scores: [] }, full, '2026-12-02', () => 'paper').record;
      assert.deepEqual(regular.questions.map(question => question.name), full.questions.map(question => question.name));
      assert.deepEqual(Object.keys(paper.resultsByQuestion).sort(), full.questions.map(question => question.name).sort());
    }
  }
  const sample = [rubrics.get('2025:math'), rubrics.get('2025:english')];
  let atlas = { scores: [], pastPapers: [] };
  for (const rubric of sample) {
    const names = rubric.subject === 'math' ? ['1', '2', '3', '4', '5', '6'] : ['1A', '1B', '2A', '2B', '3', '4A', '4B', '5'];
    const picked = new Map(rubric.questions.flatMap((question, index) => question.items.map(item => [itemKey(index, item.label), true])));
    const full = tally(rubric, picked);
    assert.equal(full.score, 120);
    assert.equal(full.max, 120);
    assert.deepEqual(full.questions.map(question => question.name), names);
    assert.deepEqual(full.questions.map(question => question.max),
      rubric.subject === 'math' ? [20, 20, 20, 20, 20, 20] : [12, 12, 12, 10, 30, 10, 12, 22]);
    if (rubric.subject === 'math') {
      assert.deepEqual(full.questions[1].items.map(item => item.max), [4, 16]);
      assert.deepEqual(full.questions[5].items.map(item => item.max), [4, 7, 9]);
    }
    const first = rubric.questions[0].items[0];
    const partial = tally(rubric, new Map([[itemKey(0, first.label), 1]]), [18]);
    assert.equal(partial.score, 1);
    assert.equal(partial.partial, 1);
    atlas = addResult(atlas, partial, '2026-12-02', () => rubric.subject).data;
    atlas = addPaperResult(atlas, partial, '2026-12-02', () => rubric.subject).data;
  }
  assert.deepEqual(atlas.scores.map(({ subject, max, selfscore }) => [subject, max, selfscore]), [['数学', 120, 1], ['英語', 120, 1]]);
  assert.deepEqual(atlas.scores.map(record => record.questions[0].minutes), [18, 18]);
  assert.deepEqual(atlas.pastPapers.map(({ subject, resultsByQuestion }) => {
    const { score, minutes } = resultsByQuestion[subject === '数学' ? '1' : '1A'];
    return [subject, score, minutes];
  }), [['数学', 1, 18], ['英語', 1, 18]]);
});

test('2025 English can be resaved after revised maxima while protecting independent records', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  const rubric = indexRubrics(data).get('2025:english');
  const selected = new Map([[itemKey(0, rubric.questions[0].items[0].label), true]]);
  const result = tally(rubric, selected);
  const oldMaxima = [8, 12, 16, 14, 30, 10, 13, 17];
  const oldResult = { ...result, questions: result.questions.map((question, index) =>
    ({ ...question, max: oldMaxima[index], score: index === 0 ? 8 : 0 })) };
  const previous = addResult({ scores: [] }, oldResult, '2026-12-02', () => 'english').data;
  const saved = addResult(previous, result, '2026-12-03');
  assert.equal(saved.record.questions[0].max, 12);
  assert.equal(saved.record.selfscore, 12);
  assert.equal(saved.record.date, '2026-12-02');
  const independent = structuredClone(previous);
  independent.scores[0].questions[0].score = 7;
  assert.throws(() => addResult(independent, result, '2026-12-03'), /配点が Study Atlas の記録と異なります/);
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

test('math revision keeps old drafts intact and preserves partial status and corrected labels', async () => {
  const exams = indexRubrics(JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8')));
  const exam = exams.get('2011:math');
  const items = exam.questions[5].items;
  assert.deepEqual(items.map(item => item.points), [4, 7, 9]);
  assert.match(items[1].weightNote, /左境界/);
  assert.equal(items[1].partial.find(tier => tier.points === 5).criterion.includes('左端'), true);
  const keys = items.map(item => itemKey(5, item.label));
  const legacy = new Map([[keys[0], 4], [keys[1], 5], [keys[2], true]]);
  const result = tally(exam, importMathDraft(exam, legacy));
  assert.equal(legacy.get(keys[0]), 4);
  assert.equal(result.score, 17);
  assert.equal(result.partial, 2);
  assert.equal(result.marked, 1);
  const oldName = itemKey(5, '(3) 2^n回後に元へ戻る');
  const fixed = importMathDraft(exams.get('2002:math'), new Map([[oldName, true]]));
  assert.equal(fixed.get(itemKey(5, '(3) 2n回後に元へ戻る')), true);
  assert.equal(fixed.has(oldName), false);
  for (const rubric of exams.values()) {
    if (rubric.subject !== 'math') continue;
    for (const q of rubric.questions) for (const item of q.items) {
      assert.ok(item.points >= 2);
      assert.match(item.weightNote, /重点/);
    }
  }
  const old = addResult({scores: []}, tally(exam, new Map([[keys[0], true]])), '2026-12-10', () => 'sample');
  const updated = addResult(old.data, result, '2026-12-14');
  assert.equal(updated.record.selfscore, 17);
  assert.equal(updated.record.date, '2026-12-10');
  assert.equal(updated.data.scores.length, 1);
  assert.equal(old.record.selfscore, 4);
});

test('English allocations: 1B is two per answer, 4B is 12–15, and confirmed Q5 selections are capped', async () => {
  const data = JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8'));
  for (const { year, questions } of data.filter(exam => exam.subject === 'english')) {
    const by = Object.fromEntries(questions.map(q => [q.atlasName, q.items]));
    const total = items => items.reduce((a, i) => a + i.points, 0);
    if (year === 2018) {
      assert.deepEqual(by['1B'].map(i => i.points), [2, 2, 2, 2, 2, 5]);
      assert.equal(total(by['2A']), 12);
      assert.deepEqual(by['5'].map(i => i.points), [4,1,1,2,1,1,2,5,2,2]);
    } else assert.ok(by['1B'].every(i => i.points === 2), String(year));
    assert.ok(total(by['4B']) >= 12 && total(by['4B']) <= 15, String(year));
    assert.equal(total(by['3']), 30);
    assert.ok(total(by['2A']) <= 13);
    if (year >= 2017) assert.equal(total(by['2A']), 12);
    if (year >= 2021) assert.deepEqual(questions.map(q => total(q.items)), [12,12,12,10,30,10,12,22]);
    for (const i of by['5'].filter(i => /選択|^\(C\) \(\d+\)$|^D .*\(\d+\)$/.test(i.label) ||
      year === 2013 && i.label !== '(8) 和訳')) assert.ok(i.points <= 2, year + ' ' + i.label);
  }
});

test('English revision preserves compatible draft marks without grading corrected 2010 answers by guess', async () => {
  const data = indexRubrics(JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8')));
  const draft = new Map([['1:空所 (1)',true], ['1:段落整序・不要段落',4], ['0:要約',true]]);
  const migrated = importEnglishDraft(data.get('2010:english'), draft);
  assert.equal(draft.size, 3);
  assert.deepEqual([...migrated], [['0:要約', true]]);
  assert.equal(importEnglishDraft(data.get('2013:english'), new Map([['6:(2) 内容説明', true]])).get('6:(2) 和訳'), true);
  assert.equal(importEnglishDraft(data.get('2018:english'), new Map([['1:15～20語程度の英語要約', 5]])).get('1:15～20語程度の英語要約'), 4);
});

test('Study Atlas permits a deliberate English resave only for its own previous points', async () => {
  const data = indexRubrics(JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8')));
  const after = tally(data.get('2007:english'), new Map());
  const old = [10,15,12,12,30,10,10,21];
  const before = {...after, questions: after.questions.map((q,i) => ({...q, max:old[i], score:0}))};
  const saved = addResult({scores:[]}, before, '2026-12-14', () => 'exam').data;
  assert.equal(addResult(saved, after, '2026-12-16').record.questions[1].max, 8);
  saved.scores[0].questions[1].score = 3;
  assert.throws(() => addResult(saved, after, '2026-12-16'), /配点が Study Atlas の記録と異なります/);
});

test('Q5 per-year estimates weigh the 2024 written and contextual tasks and correct phantom fields', async () => {
  const data = indexRubrics(JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8')));
  const totals = [20,21,23,25,25,25,25,24,25,24,22,20,23,19,23,20,20,20,21,20,20,22,22,22,22,22];
  for (let year = 2000; year <= 2025; year++) {
    const rec = data.get(year + ':english');
    const q5 = rec.questions.find(q => q.atlasName === '5');
    assert.equal(tally(rec, new Map()).questions.find(q => q.name === '5').max, totals[year - 2000], String(year));
    assert.ok(q5.items.every(i => i.partial.length || i.points <= 2 || (i.label.endsWith('語句整序') && i.points === 3)), String(year));
  }
  const y2006 = data.get('2006:english').questions.at(-1).items;
  assert.equal(y2006.filter(i => /^\(1[a-z]\)/.test(i.label)).length, 3);
  const y2024 = data.get('2024:english');
  assert.deepEqual(y2024.questions.at(-1).items.map(i => i.points), [4,3,5,1,1,1,1,1,1,2,2]);
  assert.deepEqual(y2024.questions.at(-1).items.slice(0,3).map(i => i.label), ['A 下線部の内容説明', 'B 語句整序', 'C 具体例を二つ説明']);
  assert.ok(y2024.sources.some(s => s.name.includes('駿台')));
  const migrated = importEnglishDraft(y2024, new Map([['7:A 抜き出し', true],['7:D (ア) (26)', true]]));
  assert.deepEqual([...migrated], [['7:D (ア) (26)', true]]);
});

test('2025 short Q5 translation is lighter than a 4B translation, including draft migration', async () => {
  const data = indexRubrics(JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8')));
  const exam = data.get('2025:english');
  const b = exam.questions.at(-1).items.find(item => item.label === 'B 和訳');
  assert.equal(b.points, 3);
  assert.ok(exam.questions.find(q => q.atlasName === '4B').items.every(item => item.points === 4));
  const priorDraft = new Map([['7:B 和訳', 3],['7:D (26)',true]]);
  const migrated = importEnglishDraft(exam, priorDraft);
  assert.equal(migrated.get('7:B 和訳'), 2);
  assert.equal(migrated.get('7:D (26)'), true);
  assert.equal(priorDraft.get('7:B 和訳'), 3);
});

test('all 26 English exams compare every Q5 translation with individual 4B translations', async () => {
  const exams = indexRubrics(JSON.parse(await readFile(new URL('../data/rubrics.json', import.meta.url), 'utf8')));
  const expected = [[4],[4,4,3],[4],[4],[3,4],[3,3],[4],[4],[4],[4],[4],[4],[4],[4],[3],[4,4],[],[],[4],[],[],[],[],[],[],[3]];
  for (const [index, points] of expected.entries()) {
    const year = 2000 + index, exam = exams.get(year + ':english');
    const questions = Object.fromEntries(exam.questions.map(q => [q.atlasName, q.items]));
    const q5 = questions['5'].filter(i => i.label.includes('和訳'));
    const b = questions['4B'].filter(i => !i.label.includes('要点説明'));
    assert.deepEqual(q5.map(i => i.points), points, String(year));
    assert.ok(b.length && q5.every(i => i.points <= Math.min(...b.map(x => x.points))), String(year));
    assert.equal(tally(exam, new Map()).max, 120);
  }
  const y = exams.get('2010:english');
  assert.deepEqual(y.questions.find(q => q.atlasName === '4B').items.map(i => i.points), [5,5,5]);
  const old = new Map([['7:(4) 和訳',5],['6:(1)',true]]);
  assert.equal(tally(y, importEnglishDraft(y, old)).score, 8);
  assert.equal(old.get('7:(4) 和訳'), 5);
});

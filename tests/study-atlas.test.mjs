import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addPaperResult, addResult, addReviewOnly, reviewNoteKey, saveResult } from '../study-atlas.mjs';

const date = '2026-11-29';
const empty = { schema_version: 1, studies: [], tasks: [], scores: [], unknown: { keep: true } };
const result = (subject = 'physics', scores = [4, 0, 1]) => ({
  year: 2026, subject, max: 60,
  questions: scores.map((score, index) => ({
    name: (subject === 'physics' ? '物理' : '化学') + (index + 1),
    score, max: 20, items: [{ name: '問ア', score, max: 20 }]
  }))
});
const add = (data, value, attemptDate = date) => addResult(data, value, attemptDate, () => 'fixture');

test('consolidates both subjects, preserves other data and updates an already saved score', () => {
  const first = add(empty, result());
  assert.equal(first.record.scoreComplete, false);
  assert.equal(first.record.selfscore, null);
  assert.equal(first.record.questions[0].selfscore, 4);
  assert.deepEqual(first.record.questions[0].subparts, result().questions[0].items);
  const second = add(first.data, result('chemistry', [3, 2, 4]), '2026-11-30');
  assert.equal(second.data.scores.length, 1);
  assert.equal(second.record.scoreComplete, true);
  assert.equal(second.record.score, 14);
  assert.equal(second.record.selfscore, 14);
  assert.equal(second.record.date, date);
  assert.deepEqual(second.data.unknown, empty.unknown);
  const rerun = add(second.data, result('physics', [0, 0, 0]));
  assert.equal(rerun.record.score, 9);
  assert.equal(rerun.record.selfscore, 9);
  assert.deepEqual(add(rerun.data, result('physics', [0, 0, 0])).data, rerun.data);
  assert.deepEqual(empty.scores, []);
});

test('preserves existing official scores, tags, and timing and finds the legacy year name', () => {
  const old = {
    id: 'legacy', name: '２０２６年度', kind: '過去問', subject: '理科',
    score: 0, max: 120, scoreComplete: false, date,
    questions: [{ name: '物理1', max: 20, score: 4, tags: ['力学'], minutes: 39 }]
  };
  const first = add({ ...empty, scores: [old] }, result());
  const second = add(first.data, result('physics', [9, 0, 0]));
  assert.equal(second.data.scores.length, 1);
  assert.equal(second.record.id, old.id);
  assert.deepEqual(second.record.questions[0], {
    ...old.questions[0], selfscore: 9, markingSystem: { date, score: 9, ownsScore: false, ownsSelfscore: true }
  });
});

test('rejects ambiguous records and existing incompatible or independently marked questions', () => {
  const old = { name: '東大 前期 2026年度', kind: '過去問', subject: '理科' };
  const data = questions => ({ ...empty, scores: [{ ...old, questions }] });
  assert.throws(() => add({ ...empty, scores: [old, old] }, result()), /複数/);
  assert.throws(() => add(data([{ name: '化学1Ⅰ', max: 10, score: 5 }]), result('chemistry')), /Ⅰ・Ⅱ/);
  assert.throws(() => add(data([{ name: '物理1', max: 20, selfscore: 7 }]), result()), /別の自己採点/);
  assert.throws(() => add(data([{ name: '物理1', max: 17 }]), result()), /配点/);
});

function mockGitHub({ privacy = true, putStatus = 200 } = {}) {
  const calls = [];
  const sha = 'a'.repeat(40);
  return {
    calls,
    sha,
    fetch: async (url, options) => {
      calls.push({ url, ...options });
      const respond = (body, status = 200) => new Response(JSON.stringify(body), { status });
      if (options.method === 'PUT') return respond({ content: { sha: 'b'.repeat(40) } }, putStatus);
      if (url.includes('study.enc.json')) return respond({ sha: '9c540539d6206131178fbff1d08ed36369c6da38' });
      if (url.includes('/contents/')) return respond({
        type: 'file', encoding: 'base64', sha,
        content: Buffer.from(JSON.stringify(empty)).toString('base64')
      });
      return respond({ private: privacy, full_name: 'kenken49-2401/study-atlas-data' });
    }
  };
}

test('validates the private store before saving against the latest content SHA', async () => {
  const api = mockGitHub();
  const record = await saveResult('fixture-token', result(), date, { fetchImpl: api.fetch });
  assert.equal(api.calls.length, 6);
  const write = api.calls.at(-1);
  assert.match(write.url, /study-atlas-data\/contents\/study-data\/study\.json$/);
  assert.equal(write.redirect, 'error');
  const payload = JSON.parse(write.body);
  assert.equal(payload.sha, api.sha);
  assert.equal(payload.branch, 'main');
  const data = JSON.parse(Buffer.from(payload.content, 'base64').toString('utf-8'));
  assert.deepEqual(data.scores, [record]);
  assert.equal(write.body.includes('fixture-token'), false);
});

test('aborts when the repository is public and reports competing writes', async () => {
  const publicStore = mockGitHub({ privacy: false });
  await assert.rejects(saveResult('test', result(), date, { fetchImpl: publicStore.fetch }), /非公開/);
  assert.equal(publicStore.calls.length, 2);
  assert.ok(publicStore.calls.every(call => !call.method));
  const conflicts = mockGitHub({ putStatus: 409 });
  await assert.rejects(saveResult('test', result(), date, { fetchImpl: conflicts.fetch }), /更新/);
  assert.equal(conflicts.calls.filter(call => call.method === 'PUT').length, 2);
});

test('keeps a compatible Atlas chemistry split and its existing official scores', () => {
  const chemistry = result('chemistry', [5, 3, 0]);
  chemistry.questions[0].items = [
    { name: 'ア', section: 1, score: 5, max: 8 },
    { name: 'イ', section: 2, score: 0, max: 12 }
  ];
  const prior = {
    id: 'split', name: '東京大学前期 2026年度', kind: '過去問', subject: '理科',
    questions: [{ name: '化学1Ⅰ', max: 8, score: 4, minutes: 6 }, { name: '化学1Ⅱ', max: 12, score: 2 }]
  };
  chemistry.questions[0].minutes = 17;
  const { data, record } = add({ ...empty, scores: [prior] }, chemistry);
  assert.deepEqual(record.questions.map(q => [q.name, q.score, q.selfscore]), [
    ['化学1Ⅰ', 4, 5], ['化学1Ⅱ', 2, 0], ['化学2', 3, 3], ['化学3', 0, 0]
  ]);
  assert.equal(record.questions[0].minutes, 6);
  assert.equal(record.questions[1].minutes, undefined);
  assert.deepEqual(data.pastPapers[0].resultsByQuestion['化学1'], { minutes: 17 });
});

test('records in Past Paper Progress while preserving history and unrelated details', () => {
  const record = {
    id: 'paper', exam: '東京大学前期', subject: '理科', year: 2026, statuses: {},
    resultsByQuestion: { '物理1': { minutes: 21 }, '化学1': { score: 10 } }
  };
  const old = { ...empty, pastPapers: [record] };
  const saved = addPaperResult(old, result(), date);
  assert.equal(saved.data.scores, empty.scores);
  assert.equal(saved.record.id, record.id);
  assert.equal(saved.record.resultsByQuestion['物理1'].minutes, 21);
  assert.equal(saved.record.resultsByQuestion['物理1'].score, 4);
  const revised = result();
  revised.questions[0].minutes = 24;
  const retimed = addPaperResult(saved.data, revised, date);
  assert.equal(retimed.record.resultsByQuestion['物理1'].minutes, 24);
  assert.equal(retimed.record.resultsByQuestion['物理1'].score, 4);
  assert.equal(saved.record.resultsByQuestion['化学1'].score, 10);
  assert.throws(() => addPaperResult(old, result('chemistry'), date), /得点が記録/);
});

test('saves reflection notes to Study Atlas without replacing another subject or a concurrent note', () => {
  const prior = add(empty, result('chemistry'));
  prior.record.reviewNotes = { 'subject:化学': '先に入力したメモ' };
  const subject = { key: 'subject:物理', text: '全体の振り返り', before: '' };
  const question = { key: 'question:物理:物理2', text: '電磁気を復習', before: '' };
  const marked = { ...result(), reviewEdits: [subject, question] };
  const withNotes = add(prior.data, marked);
  assert.deepEqual(withNotes.record.reviewNotes, {
    'subject:化学': '先に入力したメモ',
    'subject:物理': '全体の振り返り',
    'question:物理:物理2': '電磁気を復習'
  });
  assert.deepEqual(add(withNotes.data, result()).record.reviewNotes, withNotes.record.reviewNotes);
  assert.deepEqual(add(withNotes.data, marked).data, withNotes.data);
  assert.throws(() => add(withNotes.data, { ...marked, reviewEdits: [{ ...subject, text: '別のメモ' }] }), /上書き/);
  const cleared = add(withNotes.data, { ...marked, reviewEdits: [{ ...subject, text: '', before: subject.text }] });
  assert.equal(Object.hasOwn(cleared.record.reviewNotes, subject.key), false);
  assert.equal(cleared.record.reviewNotes[question.key], question.text);
  assert.throws(() => add(prior.data, { ...marked, reviewEdits: [{ ...subject, text: 'a'.repeat(2001) }] }), /2,000/);
});

test('matches Atlas question groups and normalizes split questions', () => {
  assert.equal(reviewNoteKey('english', '１Ａ'), reviewNoteKey('english', '1B'));
  assert.equal(reviewNoteKey('chemistry', '化学１Ⅱ'), 'question:化学:化学1');
  assert.equal(reviewNoteKey('math', '大問3'), 'question:数学:3');
});

test('can attach a comment to a previously saved exam without touching scores or date', () => {
  const previous = add(empty, result()).data;
  const out = addReviewOnly(previous, { ...result('physics', [0, 0, 0]),
    reviewEdits: [{ key: 'question:物理:物理2', text: 'メモだけ', before: '' }]
  });
  assert.deepEqual(out.record, { ...previous.scores[0], reviewNotes: { 'question:物理:物理2': 'メモだけ' } });
  assert.throws(() => addReviewOnly(empty, result()), /採点記録/);
});

import { prepareStudyBase, clearStudyBase } from '../study-atlas.mjs';
test('warm write checks privacy and migration, new credentials trigger fresh read', async () => {
  const api = mockGitHub();
  await prepareStudyBase('test',api.fetch);
  api.calls.length = 0;
  await saveResult('test', result(), date, {fetchImpl:api.fetch});
  assert.equal(api.calls.length,3);
  assert.equal(api.calls[2].method,'PUT');
  api.calls.length = 0;
  await saveResult('new',result(),date,{fetchImpl:api.fetch});
  assert.equal(api.calls.length,6);
  clearStudyBase();
});
test('warm write stops on changed destination and does not replay 422',async () => {
  for (const mode of ['public','rename','legacy','422','offline']) {
    const api = mockGitHub({putStatus:422});
    let changed = false;
    const fetchImpl = async (url,options) => {
      if (changed && mode==='offline') throw new TypeError('offline');
      if (changed && mode==='legacy' && url.includes('study.enc')) return Response.json({sha:'0'.repeat(40)});
      if (changed && ['public','rename'].includes(mode) && !url.includes('/contents/')) {
        return Response.json({private:mode!=='public',full_name:mode==='rename'?'other':'kenken49-2401/study-atlas-data'});
      }
      return api.fetch(url,options);
    };
    await prepareStudyBase('test',fetchImpl);
    changed = true;
    await assert.rejects(saveResult('test',result(),date,{fetchImpl}));
    assert.equal(api.calls.filter(x=>x.method==='PUT').length,Number(mode==='422'));
  }
});

import { hasRevisedEnglishRubric, isScience, subjects } from './marking.mjs?v=english-q5-20261216';

// Study Atlas's private store and migration guard in anki-synchronizer e3ba6b5.
const repository = 'https://api.github.com/repos/kenken49-2401/study-atlas-data';
const contentUrl = repository + '/contents/study-data/study.json';
const legacyUrl = 'https://api.github.com/repos/kenken49-2401/anki-synchronizer/contents/study-data/study.enc.json?ref=prototype%2Fstudy-data';
const legacySha = '9c540539d6206131178fbff1d08ed36369c6da38';
const validSha = sha => /^[a-f0-9]{40}$/.test(sha ?? '');
const scienceNames = [subjects.physics, subjects.chemistry].flatMap(subject => [1, 2, 3].map(index => subject + index));
const atlasSubject = subject => isScience(subject) ? '理科' : subject === 'math' ? '数学' : subjects[subject];
export const reviewNoteLimit = 2000;

export function reviewNoteKey(subject, question = null) {
  const label = isScience(subject) ? subjects[subject] : atlasSubject(subject);
  if (!label) throw Error('科目を確認してください。');
  if (question === null) return 'subject:' + label;
  const value = question.normalize('NFKC').trim().replace(/^大問(?=\d)/, '');
  const key = subject === 'english' ? value.replace(/^([124])(?:A(?:[・･/+]?(?:[124])?B)?|B)$/, '$1') :
    subject === 'chemistry' ? value.replace(/^(化学[123])I{1,2}$/, '$1') : value;
  return 'question:' + label + ':' + key;
}

function mergeReviewNotes(prior, result) {
  const edits = result.reviewEdits ?? [];
  if (!edits.length) return {};
  const allowed = new Set([reviewNoteKey(result.subject), ...result.questions.map(q => reviewNoteKey(result.subject, q.name))]);
  const reviewNotes = { ...prior?.reviewNotes };
  for (const { key, text, before } of edits) {
    if (!allowed.has(key) || typeof text !== 'string' || typeof before !== 'string' || text.length > reviewNoteLimit) {
      throw Error('振り返りメモの保存先、または文字数を確認してください（2,000文字以内）。');
    }
    const current = Object.hasOwn(reviewNotes, key) ? reviewNotes[key] : '';
    if (current === text) continue;
    if (current !== before) throw Error('同じ欄にStudy Atlasの別のメモがあります。上書きせずに止めました。Study Atlasで内容を確認してください。');
    if (text) reviewNotes[key] = text;
    else delete reviewNotes[key];
  }
  return { reviewNotes };
}

const chemistrySplits = scienceNames.filter(name => name.startsWith('化学')).flatMap(name => [name + 'Ⅰ', name + 'Ⅱ']);
const hasMinutes = question => Number.isSafeInteger(question.minutes) && question.minutes > 0;

function normalizeExam(name) {
  return name.normalize('NFKC').replace(/[\s・:()]/g, '').replace(/東大/g, '東京大学').replace(/年度|年/g, '');
}

function isExam(record, year, subject) {
  return record?.kind === '過去問' && record.examFormat !== 'common' &&
    record.subject === subject && typeof record.name === 'string' &&
    [String(year), '東京大学前期' + year, year + '東京大学前期', '東京大学' + year, year + '東京大学'].includes(normalizeExam(record.name));
}

function markedQuestion(prior, item, date, allowRevisedMax) {
  const previousMark = prior?.markingSystem?.score;
  const ownScore = prior?.score == null || (prior.markingSystem?.ownsScore === true && prior.score === previousMark);
  const ownSelfscore = prior?.selfscore == null ||
    (prior.markingSystem?.ownsSelfscore === true && prior.selfscore === previousMark);
  if (prior && prior.max !== item.max &&
      !(allowRevisedMax && Number.isFinite(previousMark) && ownScore && ownSelfscore)) {
    throw Error(item.name + 'の配点が Study Atlas の記録と異なります。Study Atlas で配点を確認してください。');
  }
  if (!ownSelfscore && prior.selfscore !== item.score) {
    throw Error(item.name + 'には別の自己採点の記録があります。Study Atlas で内容を確認してください。');
  }
  return {
    ...prior,
    name: item.name,
    max: item.max,
    tags: prior?.tags ?? [],
    score: ownScore ? item.score : prior.score,
    selfscore: item.score,
    ...(hasMinutes(item) ? { minutes: item.minutes } : {}),
    ...(ownScore ? { subparts: item.items } : {}),
    markingSystem: { date, score: item.score, ownsScore: ownScore, ownsSelfscore: ownSelfscore }
  };
}

function hasWholeScience(questions, field) {
  return scienceNames.every(name => {
    const whole = questions.find(question => question.name === name);
    if (whole) return Number.isFinite(whole[field]);
    if (name.startsWith('物理')) return false;
    return ['Ⅰ', 'Ⅱ'].every(suffix =>
      questions.some(question => question.name === name + suffix && Number.isFinite(question[field])));
  });
}

function atlasQuestions(result, previousQuestions) {
  return result.questions.flatMap(question => {
    const names = [question.name + 'Ⅰ', question.name + 'Ⅱ'];
    const split = names.map(name => previousQuestions.find(previous => previous.name === name));
    if (!split.some(Boolean)) return [question];
    if (!split.every(Boolean) || previousQuestions.some(previous => previous.name === question.name) ||
        question.items.some(item => item.section !== 1 && item.section !== 2)) {
      throw Error(question.name + 'の既存記録はⅠ・Ⅱに分かれています。「過去問埋め」を保存先として選べます。');
    }
    return names.map((name, index) => {
      const items = question.items.filter(item => item.section === index + 1);
      return {
        name,
        items,
        max: items.reduce((sum, item) => sum + item.max, 0),
        score: items.reduce((sum, item) => sum + item.score, 0)
      };
    });
  });
}

export function addResult(data, result, date, makeId = () => crypto.randomUUID()) {
  const subject = atlasSubject(result.subject);
  const science = isScience(result.subject);
  const candidates = data.scores.filter(record => isExam(record, result.year, subject));
  if (candidates.length > 1) throw Error('Study Atlas に同じ年度・科目の記録が複数あります。先に記録を確認してください。');
  const [prior] = candidates;
  const questions = prior?.questions ?? [];
  if (prior && (!Array.isArray(questions) || !questions.length || questions.some(question => !question || typeof question.name !== 'string') ||
      new Set(questions.map(question => question.name)).size !== questions.length ||
      questions.some(question => science ?
        question.name.startsWith(subjects[result.subject]) && !scienceNames.includes(question.name) && !chemistrySplits.includes(question.name) :
        !result.questions.some(incoming => incoming.name === question.name)))) {
    throw Error('Study Atlas の既存記録には異なる大問形式が使われています。内容を確認してください。');
  }
  const incoming = science ? atlasQuestions(result, questions) : result.questions;
  const allowRevisedMax = result.subject === 'english' && (result.year === 2025 || result.englishQ5Revision === true || hasRevisedEnglishRubric(result.year));
  const annotated = new Map(incoming.map(item => [
    item.name, markedQuestion(questions.find(question => question.name === item.name), item, date, allowRevisedMax)
  ]));
  const merged = questions.map(question => annotated.get(question.name) ?? question);
  for (const question of annotated.values()) {
    if (!questions.some(previous => previous.name === question.name)) merged.push(question);
  }
  const order = question => science ? scienceNames.indexOf(question.name.slice(0, 3)) :
    incoming.findIndex(item => item.name === question.name);
  merged.sort((a, b) => order(a) - order(b));
  const max = science ? 120 : result.max;
  const total = field => Math.round(merged.reduce((sum, question) => sum + (question[field] ?? 0), 0) * 1e8) / 1e8;
  const maxComplete = total('max') === max;
  const isComplete = field => maxComplete &&
    (science ? hasWholeScience(merged, field) : merged.every(question => Number.isFinite(question[field])));
  const scoreComplete = isComplete('score');
  const selfscore = isComplete('selfscore') ? total('selfscore') : null;
  const record = {
    ...prior,
    id: prior?.id ?? makeId(),
    date: prior?.date || date,
    kind: '過去問',
    name: prior?.name ?? '東京大学前期 ' + result.year + '年度',
    subject,
    examFormat: 'secondary',
    max,
    score: scoreComplete ? total('score') : 0,
    scoreComplete,
    selfscore,
    parts: merged.map(question => question.score ?? null),
    questions: merged,
    subjectTags: prior?.subjectTags ?? [],
    ...mergeReviewNotes(prior, result)
  };
  if (scoreComplete && (record.score < 0 || record.score > max)) throw Error('既存の得点が満点の範囲外です。');
  let updated = { ...data, scores: prior ? data.scores.map(entry => entry === prior ? record : entry) : [...data.scores, record] };
  const splitTimes = result.questions.filter(question => hasMinutes(question) && annotated.has(question.name + 'Ⅰ'));
  if (splitTimes.length) {
    updated = updatePaper(updated, result.year, subject, splitTimes, makeId,
      (previous, question) => ({ ...previous, minutes: question.minutes })).data;
  }
  return { data: updated, record };
}

export function addReviewOnly(data, result) {
  const candidates = data.scores.filter(record => isExam(record, result.year, atlasSubject(result.subject)));
  if (candidates.length !== 1) throw Error('メモだけ保存するには、同じ年度・科目の採点記録が1件必要です。');
  const [prior] = candidates;
  const prefix = reviewNoteKey(result.subject);
  const questions = (prior.questions ?? []).filter(q => typeof q.name === 'string' &&
    (!isScience(result.subject) || q.name.startsWith(subjects[result.subject])));
  if (isScience(result.subject) && !questions.length) throw Error('この科目の採点記録がまだありません。');
  const available = new Set([prefix, ...questions.map(q => reviewNoteKey(result.subject, q.name))]);
  if ((result.reviewEdits ?? []).some(edit => !available.has(edit.key))) {
    throw Error('一部の大問が Study Atlas の採点記録にありません。');
  }
  const record = { ...prior, ...mergeReviewNotes(prior, result) };
  return { data: { ...data, scores: data.scores.map(entry => entry === prior ? record : entry) }, record };
}

function updatePaper(data, year, subject, questions, makeId, update) {
  const papers = data.pastPapers ?? [];
  if (!Array.isArray(papers)) throw Error('Study Atlas の過去問埋めの形式を確認してください。');
  const matches = papers.filter(paper => paper?.subject === subject && paper.year === year &&
    typeof paper.exam === 'string' && normalizeExam(paper.exam) === '東京大学前期');
  if (matches.length > 1) throw Error('過去問埋めに同じ年度・科目が複数あります。記録を確認してください。');
  const [prior] = matches;
  const resultsByQuestion = { ...prior?.resultsByQuestion };
  for (const question of questions) {
    resultsByQuestion[question.name] = update(resultsByQuestion[question.name], question);
  }
  const record = {
    id: prior?.id ?? makeId(),
    exam: '東京大学前期',
    subject,
    year,
    statuses: {},
    ...prior,
    resultsByQuestion
  };
  return { data: { ...data, pastPapers: prior ? papers.map(paper => paper === prior ? record : paper) : [...papers, record] }, record };
}

export function addPaperResult(data, result, date, makeId = () => crypto.randomUUID()) {
  return updatePaper(data, result.year, atlasSubject(result.subject), result.questions, makeId, (previous, question) => {
    if (previous?.score != null && previous.score !== question.score &&
        previous.markingSystem?.score !== previous.score) {
      throw Error(question.name + 'には過去問埋めの得点が記録されています。Study Atlas で内容を確認してください。');
    }
    const time = hasMinutes(question) ? { minutes: question.minutes } : {};
    if (previous?.score === question.score) return { ...previous, ...time };
    return { ...previous, ...time, score: question.score, markingSystem: { score: question.score, date } };
  });
}

async function requireOk(response, message) {
  if (!response.ok) throw Error(message + '（HTTP ' + response.status + '）。');
  return response.json();
}

function encode(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (bytes.length > 900000) throw Error('学習データが大きすぎます。');
  let raw = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    raw += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(raw);
}

// Session only. Scope to the credential and transport, and consume once.
let snapshot;
let epoch = 0;
export function clearStudyBase() {
  snapshot = undefined;
  epoch++;
}
function store(token, fetchImpl) {
  if (!token.trim() || /[\r\n]/.test(token)) throw Error('GitHub トークンを入力してください。');
  const headers = {
    Authorization: 'Bearer ' + token.trim(),
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const options = { headers, cache: 'no-store', redirect: 'error' };
  const verifyPrivacy = async () => {
    const metadata = await requireOk(await fetchImpl(repository, options), '非公開リポジトリを確認できません。トークンの権限をご確認ください');
    if (metadata.private !== true || metadata.full_name !== 'kenken49-2401/study-atlas-data') {
      throw Error('Study Atlas の非公開リポジトリを確認できません。');
    }
  };
  const verifyLegacy = async () => {
    const legacy = await requireOk(await fetchImpl(legacyUrl, options), 'Study Atlas の旧保存先を確認できません');
    if (legacy.sha !== legacySha) throw Error('Study Atlas の旧保存先が更新されています。Study Atlas で新旧の記録を確認してください。');
  };
  const verifyStore = () => Promise.all([verifyPrivacy(), verifyLegacy()]);
  async function read() {
    await verifyStore();
    const remote = await requireOk(await fetchImpl(contentUrl + '?ref=main', options), 'Study Atlas のデータを読み込めません');
    if (remote.type !== 'file' || remote.encoding !== 'base64' || !validSha(remote.sha) ||
        typeof remote.content !== 'string' || remote.content.length > 2 * 1024 * 1024) {
      throw Error('Study Atlas のデータ形式が正しくありません。');
    }
    const bytes = Uint8Array.from(atob(remote.content.replace(/\s/g, '')), char => char.charCodeAt(0));
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (data?.schema_version !== 1 || !['scores', 'studies', 'tasks'].every(key => Array.isArray(data[key]))) {
      throw Error('Study Atlas のデータ形式が正しくありません。');
    }
    return {sha:remote.sha, data};
  }
  return {read, verifyStore, options, headers};
}

export async function prepareStudyBase(token, fetchImpl = fetch) {
  clearStudyBase();
  const started = epoch;
  const base = await store(token, fetchImpl).read();
  if (epoch === started) snapshot = {token, fetchImpl, base, at:Date.now()};
}

async function destinationState(data, result) {
  const subject = atlasSubject(result.subject);
  const scores = data.scores.filter(entry => isExam(entry,result.year,subject));
  const papers = (data.pastPapers ?? []).filter(entry => entry.subject === subject && entry.year === result.year);
  const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([scores,papers])));
  return {hash:Array.from(new Uint8Array(hash)).join('.'), exists:!!(scores.length || papers.length)};
}

export async function baseVersion(token,result) {
  const current = snapshot;
  if (current?.token !== token || Date.now()-current.at < 0 || Date.now()-current.at >= 300000) return null;
  return (await destinationState(current.base.data,result)).hash;
}

export async function saveResult(token, result, date, { fetchImpl = fetch, target = 'scores', guard, applied } = {}) {
  const {read, verifyStore, options, headers} = store(token, fetchImpl);
  const prior = snapshot;
  clearStudyBase();
  const started = epoch;
  const age = prior && Date.now() - prior.at;
  const cached = prior?.token === token && prior.fetchImpl === fetchImpl &&
    age >= 0 && age < 300000 ? prior.base : undefined;
  return attempt(undefined, cached);

  async function attempt(previous, base) {
    const remote = base || await read();
    const data = remote.data;
    const state = guard && await destinationState(data,result);
    if (guard && applied && applied === state.hash) {
      if (base) return attempt();
      return {date};
    }
    // Replay only if neither destination changed during the racing write.
    if (previous && ['scores', 'pastPapers'].some(key =>
      JSON.stringify(previous[key]) !== JSON.stringify(data[key]))) {
      throw Error('得点または過去問が更新されました。Study Atlas で内容を確認してください。');
    }
    const updated = target === 'paper' ? addPaperResult(data, result, date) :
      target === 'review' ? addReviewOnly(data, result) : addResult(data, result, date);
    if (JSON.stringify(updated.data) === JSON.stringify(data)) {
      if (base) return attempt(data);
      return updated.record;
    }
    if (guard) await guard(state.hash,(await destinationState(updated.data,result)).hash,state.exists);
    const payload = { message: target === 'review' ? 'Save UTokyo reflection notes' : 'Save UTokyo science self-marking', branch: 'main', sha: remote.sha, content: encode(updated.data) };
    await verifyStore();
    if (started !== epoch) throw Error('接続または保存操作が変わりました。再度保存してください。');
    const response = await fetchImpl(contentUrl, {
      ...options,
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (response.status === 409 && !previous) return attempt(data);
    if (response.status === 409 || response.status === 422) {
      throw Error('保存先が更新されたか、トークンに書き込み権限がありません。確認してから再度保存してください。');
    }
    const saved = await requireOk(response, 'Study Atlas に保存できません');
    if (!validSha(saved.content?.sha)) throw Error('保存結果を確認できませんでした。Study Atlas の記録をご確認ください。');
    if (started === epoch) snapshot = {token, fetchImpl, at:Date.now(),
      base:{sha:saved.content.sha, data:structuredClone(updated.data)}};
    return updated.record;
  }
}

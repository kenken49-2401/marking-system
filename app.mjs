import {enqueue, drain, pending, cancel} from './outbox.mjs?v=english-q5-20261216';
import { examKey, firstYear, indexRubrics, isScience, itemKey, lastYear, localDate, hasRevisedEnglishRubric, importEnglishDraft, importMathDraft, restoreSelection, subjects, tally } from './marking.mjs?v=english-q5-20261216';
import { reviewNoteKey, reviewNoteLimit, clearStudyBase, prepareStudyBase } from './study-atlas.mjs?v=english-q5-20261216';
import { forgetToken, loadToken, storeToken } from './device-token.mjs';

const get = id => document.getElementById(id);
const setText = (id, text) => { get(id).textContent = text; };
const yearSelect = get('year');
const subjectButtons = document.querySelectorAll('[data-subject]');
const sheet = get('sheet');
const form = get('save-form');
const partialDialog = get('partial-dialog');
const partialForm = get('partial-form');
const tokenField = form.elements.token;
const dateField = form.elements.date;
const submitSave = get('submit-save');
const settings = get('token-settings');
const forgetButton = get('forget-token');
const selectedByExam = new Map();
const draftsKey = 'marking-system-drafts-v1';
const reviewKey = 'marking-system-review-v1';
const timesKey = 'marking-system-times-v1';
const viewKey = 'marking-system-view-v1';
const rate = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 });
const scienceStreams = ['理科一類', '理科二類', '理科三類'];
let rubrics;
let averages;
let averagesLoading = false;
let activeSubject = 'physics';
let rubric;
let selected;
let minutes;
let questionViews = [];
let editingItem;
let busy = false;
let rememberedToken = '';
tokenField.addEventListener('input', clearStudyBase);
window.addEventListener('pagehide', clearStudyBase);

function readStorage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
  catch { return fallback; }
}

function writeStorage(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { /* Selection remains available in memory. */ }
}

const view = readStorage(viewKey, {});
const drafts = readStorage(draftsKey, {});
const storedReview = readStorage(reviewKey, {});
const reviews = typeof storedReview === 'object' && !Array.isArray(storedReview) ? storedReview : {};
const storedTimes = readStorage(timesKey, {});
const savedTimes = typeof storedTimes === 'object' && !Array.isArray(storedTimes) ? storedTimes : {};
if (drafts && typeof drafts === 'object') {
  for (const [key, values] of Object.entries(drafts)) {
    if (!Array.isArray(values)) continue;
    const marks = new Map();
    for (const value of values) {
      if (typeof value === 'string') marks.set(value, true);
      else if (Array.isArray(value) && typeof value[0] === 'string' &&
               (value[1] === true || typeof value[1] === 'number')) marks.set(value[0], value[1]);
    }
    selectedByExam.set(key, marks);
  }
}

function rememberView() {
  writeStorage(viewKey, { year: Number(yearSelect.value), subject: activeSubject, theme: document.documentElement.dataset.theme });
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const button = get('theme');
  button.textContent = theme === 'dark' ? '☀' : '☾';
  button.setAttribute('aria-label', theme === 'dark' ? 'ライトモードに切り替え' : 'ダークモードに切り替え');
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function sourceLink(source) {
  const link = element('a', '', source.name);
  link.href = source.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function averageTable(title, scores, source, digits, groups = scienceStreams) {
  const table = element('table', 'admission-table');
  const caption = element('caption', '', title);
  const body = element('tbody');
  for (const [index, stream] of groups.entries()) {
    const row = element('tr');
    const name = element('th', '', stream);
    name.scope = 'row';
    row.append(name, element('td', '', Number.isFinite(scores[index]) ? scores[index].toFixed(digits) + '点' : '資料なし'));
    body.append(row);
  }
  table.append(caption, body);
  const attribution = element('p', 'admission-source');
  const host = new URL(source.url).hostname.replace(/^www\./, '');
  attribution.append('出典：', sourceLink(source), '（' + host + '）');
  const group = element('div');
  group.append(table, attribution);
  return group;
}

function renderAverages() {
  if (!rubric || averages === undefined) return;
  const target = get('admission-results');
  if (!averages) {
    target.replaceChildren(element('p', '', '平均点データを読み込めませんでした。'));
    return;
  }
  const { year, subject } = rubric;
  const subjectData = isScience(subject) ? averages.subjects[year] : averages.mathAndEnglish?.[year]?.[subject];
  const subjectTitle = subjects[subject];
  const entries = [];
  if (subjectData) {
    const max = isScience(subject) ? 60 : 120;
    entries.push(averageTable(subjectTitle + '（' + max + '点満点・開示集計）',
      subjectData[subject] ?? subjectData.scores, subjectData.source, 1, subjectData.groups));
    entries.push(element('p', '', '成績を提供した合格者の集計です。大学公式の科目別平均点ではありません。'));
  } else {
    entries.push(element('p', '', year + '年度の' + subjectTitle + 'の合格者平均点は、出典を確認できる資料がありません。'));
  }
  if (!isScience(subject)) {
    const { years, source, official } = averages.totals;
    const total = years[year];
    if (total) {
      const totalSource = official.years.includes(year) ? official.source : source;
      entries.push(averageTable('総合点（550点満点・共通テスト等の換算点を含む）',
        total, totalSource, 4));
    } else {
      entries.push(element('p', '', '総合平均点も出典を確認できる資料がありません。'));
    }
  }
  target.replaceChildren(...entries);
}

get('admission-averages').addEventListener('toggle', async event => {
  if (!event.currentTarget.open || averages || averagesLoading) return;
  averagesLoading = true;
  try {
    const response = await fetch('./data/admission-averages.json');
    if (!response.ok) throw Error();
    averages = await response.json();
  } catch {
    averages = null;
  } finally {
    averagesLoading = false;
  }
  renderAverages();
});

function storeSelection() {
  writeStorage(draftsKey, Object.fromEntries([...selectedByExam].map(([key, values]) => [key, [...values]])));
}

function showScore() {
  const result = tally(rubric, selected);
  setText('score', result.score);
  setText('score-max', ' / ' + result.max + '点');
  setText('rate', rate.format(result.score * 100 / result.max) + '%');
  const count = '正解 ' + result.marked + ' / ' + result.count + ' 小問';
  setText('marked-count', result.partial ? count + ' ・ 部分点 ' + result.partial + ' 小問' : count);
  get('reset').disabled = !result.score;
  result.questions.forEach((question, index) => {
    const { subtotal, segment } = questionViews[index];
    subtotal.textContent = question.score + ' / ' + question.max + '点';
    segment.style.width = (question.score * 100 / result.max) + '%';
  });
  refreshSaveOptions(result);
  return result;
}

function updateMark(key, mark, render) {
  if (mark) selected.set(key, mark);
  else selected.delete(key);
  render();
  storeSelection();
  setText('save-status', '');
  showScore();
}

function partialChoice(value, points, criterion, checked) {
  const label = element('label', 'partial-option');
  const input = element('input');
  input.type = 'radio';
  input.name = 'points';
  input.value = value;
  input.checked = checked;
  const text = element('span');
  text.append(element('strong', '', points), element('span', '', criterion));
  label.append(input, text);
  return label;
}

function openPartial(question, item, key, render) {
  editingItem = { key, render };
  const mark = selected.get(key) ?? 0;
  const partial = item.partial;
  setText('partial-title', item.points === 1 ? '採点基準' : '部分点');
  setText('partial-item', question.label + ' ' + item.label + '（' + item.points + '点満点）');
  setText('partial-weight-note', item.weightNote ?? '');
  get('partial-weight-note').hidden = !item.weightNote;
  const custom = typeof mark === 'number' && mark > 0 && !partial.some(tier => tier.points === mark);
  const choices = [partialChoice('0', '0点', '加点できる途中過程や答えが確認できない。', mark === 0)];
  choices.push(...partial.map(tier => partialChoice(String(tier.points), tier.points + '点', tier.criterion, mark === tier.points)));
  if (partial.length < item.points - 1) {
    choices.push(partialChoice('custom', '独自の部分点を入力', '該当する基準がない点数は、答案に残る正しい途中過程を確認して入力します。', custom));
  }
  choices.push(partialChoice('full', item.points + '点', '求められた答え・理由・記述がそろっている。', mark === true));
  get('partial-options').replaceChildren(...choices);
  partialForm.elements.custom.max = item.points - 1;
  partialForm.elements.custom.value = custom ? mark : '';
  togglePartialCustom();
  partialDialog.showModal();
}

function togglePartialCustom() {
  const active = partialForm.elements.points.value === 'custom';
  get('partial-custom').hidden = !active;
  partialForm.elements.custom.required = active;
  partialForm.elements.custom.disabled = !active;
}

partialForm.addEventListener('change', togglePartialCustom);
partialForm.addEventListener('submit', event => {
  event.preventDefault();
  const value = partialForm.elements.points.value;
  const mark = value === 'full' ? true : value === 'custom' ? partialForm.elements.custom.valueAsNumber : Number(value);
  updateMark(editingItem.key, mark, editingItem.render);
  partialDialog.close();
});
get('cancel-partial').addEventListener('click', () => partialDialog.close());

function resizeReviewField(input) {
  input.style.height = '';
  const border = input.offsetHeight - input.clientHeight;
  if (input.scrollHeight > input.clientHeight) input.style.height = (input.scrollHeight + border) + 'px';
}

function resizeReviewFields() {
  sheet.querySelectorAll('.review-field textarea').forEach(resizeReviewField);
}

window.addEventListener('resize', resizeReviewFields);

function makeReviewField(key, label) {
  const exam = examKey(rubric.year, rubric.subject);
  const draft = reviews[exam] ??= {};
  const wrapper = element('label', 'review-field', label);
  const input = element('textarea');
  input.rows = 2;
  input.maxLength = reviewNoteLimit;
  input.placeholder = '次に見直したいことなど';
  input.value = draft[key]?.text ?? '';
  input.addEventListener('input', () => {
    resizeReviewField(input);
    draft[key] = { text: input.value, before: draft[key]?.before ?? '' };
    writeStorage(reviewKey, reviews);
    setText('save-status', '');
  });
  wrapper.append(input);
  return wrapper;
}

function pendingReview(result) {
  const draft = reviews[examKey(result.year, result.subject)] ?? {};
  const keys = new Set([reviewNoteKey(result.subject), ...result.questions.map(q => reviewNoteKey(result.subject, q.name))]);
  return [...keys].flatMap(key => {
    const edit = draft[key];
    const text = edit?.text?.trim();
    return typeof text === 'string' && text !== edit.before ? [{ key, text, before: edit.before }] : [];
  });
}

function renderQuestion(question, index, reviewKeys) {
  const section = element('section', 'question');
  const heading = element('div', 'question-heading');
  const title = element('h3', '', question.label);
  title.id = 'question-' + index;
  section.setAttribute('aria-labelledby', title.id);
  const subtotal = element('span', 'question-score');
  const segment = element('span');
  const timeLabel = element('label', 'question-time', '所要時間');
  const timeInput = element('input');
  timeInput.type = 'number';
  timeInput.min = 1;
  timeInput.step = 1;
  timeInput.inputMode = 'numeric';
  timeInput.placeholder = '—';
  timeInput.setAttribute('aria-label', question.label + 'の所要時間（分）');
  timeInput.value = minutes[index] ?? '';
  timeLabel.append(timeInput, element('span', '', '分'));
  timeInput.addEventListener('input', () => {
    const entered = timeInput.valueAsNumber;
    timeInput.setCustomValidity(Number.isInteger(entered) && !Number.isSafeInteger(entered) ?
      '所要時間が大きすぎます。' : '');
    if (!timeInput.validity.valid) return;
    minutes[index] = Number.isFinite(entered) ? entered : null;
    writeStorage(timesKey, savedTimes);
    setText('save-status', '');
  });
  const actions = element('div', 'question-actions');
  actions.append(timeLabel, subtotal);
  heading.append(title, actions);
  const items = element('div', 'items');
  const renderItems = [];
  for (const item of question.items) {
    const key = itemKey(index, item.label);
    const entry = element('div', 'item-entry');
    const label = element('label', 'item');
    const input = element('input');
    input.type = 'checkbox';
    input.setAttribute('aria-label', question.label + ' ' + item.label + '、' + item.points + '点');
    const tile = element('span', 'tile');
    const itemName = element('span', 'item-name');
    const icon = element('span', 'state-icon');
    icon.setAttribute('aria-hidden', 'true');
    itemName.append(icon, document.createTextNode(item.label));
    const score = element('small');
    tile.append(itemName, score);
    const render = () => {
      const mark = selected.get(key);
      input.checked = mark === true;
      input.indeterminate = typeof mark === 'number';
      score.textContent = input.indeterminate ? mark + ' / ' + item.points + '点' : item.points + '点';
    };
    input.addEventListener('change', () => updateMark(key, input.checked, render));
    label.append(input, tile);
    entry.append(label);
    if (item.points > 1 || item.weightNote) {
      const buttonLabel = item.points > 1 ? '部分点' : '採点基準';
      const partialButton = element('button', 'partial-button', buttonLabel);
      partialButton.type = 'button';
      partialButton.setAttribute('aria-label', question.label + ' ' + item.label + 'の' + buttonLabel);
      partialButton.addEventListener('click', () => openPartial(question, item, key, render));
      entry.append(partialButton);
    }
    items.append(entry);
    render();
    renderItems.push(render);
  }
  section.append(heading, items);
  const noteKey = reviewKeys[index];
  if (reviewKeys.lastIndexOf(noteKey) === index) {
    const name = noteKey.split(':').at(-1);
    const label = /^\d+$/.test(name) ? '第' + name + '問' : question.label;
    section.append(makeReviewField(noteKey, label + 'の振り返りメモ'));
  }
  return { section, subtotal, segment, renderItems, timeInput };
}

function setExam() {
  for (const option of yearSelect.options) {
    option.disabled = !rubrics.has(examKey(Number(option.value), activeSubject));
  }
  if (yearSelect.selectedOptions[0]?.disabled) {
    const latest = [...yearSelect.options].find(option => !option.disabled);
    if (latest) yearSelect.value = latest.value;
  }
  const key = examKey(Number(yearSelect.value), activeSubject);
  rubric = rubrics.get(key);
  setText('save-status', '');
  for (const button of subjectButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.subject === activeSubject));
  }
  rememberView();
  sheet.hidden = !rubric;
  get('load-state').hidden = !!rubric;
  if (!rubric) {
    setText('load-state', 'この年度・科目の採点基準を利用できません。');
    get('source-list').replaceChildren();
    get('rubric-notes').hidden = true;
    return;
  }
  // Preserve pre-revision math marks. Times, notes and pending writes keep their original keys.
  const q5Revised = rubric.subject === 'english' && rubric.englishQ5Revision === true;
  const compositionRevised = q5Revised && rubric.year === 2018;
  const crossYearTranslation = q5Revised && rubric.englishQ5TranslationRevision === true;
  const translationRevised = q5Revised && rubric.year === 2025;
  const revisedEnglish = q5Revised || (rubric.subject === 'english' && hasRevisedEnglishRubric(rubric.year));
  const previousEnglishKey = key + ':20261216';
  const previousQ5Key = previousEnglishKey + '-q5';
  const previousDraftKey = rubric.subject === 'math' ? key + ':20261214'
    : crossYearTranslation ? previousQ5Key + '-crossyear'
    : compositionRevised ? previousQ5Key + '-2018-content'
    : translationRevised ? previousQ5Key + '-translation3'
    : q5Revised ? previousQ5Key : revisedEnglish ? previousEnglishKey : key;
  const draftKey = rubric.englishAllocationRevision ? key + ":allocation-" + rubric.englishAllocationRevision : previousDraftKey;
  const legacy = draftKey !== key && ((draftKey !== previousDraftKey ? selectedByExam.get(previousDraftKey) : undefined) ?? ((crossYearTranslation || translationRevised || compositionRevised) ? selectedByExam.get(previousQ5Key) : undefined)
    ?? (q5Revised ? selectedByExam.get(previousEnglishKey) : undefined) ?? selectedByExam.get(key));
  selected = legacy && !selectedByExam.has(draftKey)
    ? (revisedEnglish ? importEnglishDraft : importMathDraft)(rubric, legacy)
    : restoreSelection(rubric, selectedByExam.get(draftKey) ?? new Map());
  selectedByExam.set(draftKey, selected);
  const notice = get('math-migration');
  notice.hidden = !legacy?.size || (!selected.size && !revisedEnglish);
  notice.textContent = notice.hidden ? '' : revisedEnglish
    ? '英語の配点を見直しました。正解は新しい配点で集計し、部分点は新しい満点未満で引き継ぎます。'
      + (q5Revised && [2014, 2020, 2022, 2023, 2024].includes(rubric.year)
        ? ' 第5問で出題形式を訂正した欄は、解答を確認して入力し直してください。' : '')
      + (rubric.year === 2010 && !selectedByExam.has(previousEnglishKey) && !selectedByExam.has(previousQ5Key)
        ? ' 第1問Bは解答欄を訂正したため、問題冊子を確認して入力し直してください。' : '')
      + ' 再保存前に部分点をご確認ください。'
    : '理系数学の配点を改訂しました。旧入力の正解は新配点で集計し、部分点は新しい満点の1点下を上限に引き継ぎました。再保存前に部分点をご確認ください。';
  const saved = savedTimes[key];
  minutes = Array.isArray(saved) ? saved.map(value => Number.isSafeInteger(value) && value > 0 ? value : null) : [];
  savedTimes[key] = minutes;
  get('subject-review').replaceChildren(makeReviewField(reviewNoteKey(rubric.subject), '科目全体の振り返りメモ'));
  const reviewKeys = tally(rubric, new Map()).questions.map(q => reviewNoteKey(rubric.subject, q.name));
  questionViews = rubric.questions.map((question, index) => renderQuestion(question, index, reviewKeys));
  get('questions').replaceChildren(...questionViews.map(question => question.section));
  resizeReviewFields();
  get('meter').replaceChildren(...questionViews.map(question => question.segment));
  setText('exam-title', rubric.year + '年度 ' + subjects[activeSubject] + 'の得点');
  renderAverages();
  const sources = rubric.sources.map(source => {
    const li = element('li');
    li.append(sourceLink(source));
    return li;
  });
  get('source-list').replaceChildren(...sources);
  get('rubric-notes').hidden = !rubric.notes;
  setText('rubric-notes', rubric.notes ?? '');
  showScore();
}

get('theme').addEventListener('click', () => {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  rememberView();
});
setTheme(view.theme === 'light' ? 'light' : 'dark');

get('reset').addEventListener('click', () => {
  if (!window.confirm('この年度・科目で選んだ小問をすべて解除しますか？')) return;
  selected.clear();
  get('math-migration').hidden = true;
  for (const question of questionViews) question.renderItems.forEach(render => render());
  storeSelection();
  setText('save-status', '');
  showScore();
});

function updateTokenStatus(message = '') {
  const saved = !!rememberedToken;
  tokenField.placeholder = saved ? '保存済み。変更する場合のみ入力' : '';
  forgetButton.hidden = !saved;
  setText('token-summary', 'GitHub 接続設定' + (saved ? '（接続情報あり）' : ''));
  const status = message || (saved ? 'このブラウザーに保存したトークンを使います。' : '');
  get('token-status').hidden = !status;
  setText('token-status', status);
}

function refreshSaveOptions(result) {
  const reviewOnly = form.elements.target.value === 'review';
  dateField.disabled = reviewOnly;
  dateField.required = !reviewOnly;
  get('save-date').hidden = reviewOnly;
  const confirmZero = !reviewOnly && result?.score === 0;
  get('confirm-zero').hidden = !confirmZero;
  form.elements.confirmZero.required = confirmZero;
  if (!confirmZero) form.elements.confirmZero.checked = false;
}

document.querySelector('a[href="#references"]').addEventListener('click', () => { get('references').open = true; });
dateField.value = localDate();
form.elements.target.addEventListener('change', () => {
  form.elements.confirmZero.checked = false;
  refreshSaveOptions(rubric && tally(rubric, selected, minutes));
  setText('save-status', '');
});
forgetButton.addEventListener('click', async () => {
  if (busy) return;
  busy = true;
  forgetButton.disabled = true;
  submitSave.disabled = true;
  try {
    clearStudyBase();
    await forgetToken();
    rememberedToken = '';
    tokenField.value = '';
    updateTokenStatus('このブラウザーから保存したトークンを削除しました。');
    tokenField.focus();
  } catch {
    updateTokenStatus('保存したトークンを削除できませんでした。');
  } finally {
    busy = false;
    forgetButton.disabled = false;
    submitSave.disabled = false;
  }
});

// Keep the receipt separate from GitHub status, which may change during edits.
const receipt = element('p', 'muted');
receipt.id = 'device-receipt';
receipt.setAttribute('role','status');
get('save-status').before(receipt);
document.addEventListener('input',()=>{receipt.textContent='';},true);
const recover = document.createElement('details');
get('save-status').after(recover);

async function listPending() {
  const jobs = await pending();
  recover.replaceChildren();
  recover.hidden = !jobs.length;
  if (!jobs.length) return;
  recover.append(element('summary','', 'GitHub 未同期 ' + jobs.length + '件（確認・再送）'));
  const retry = element('button','','同じ接続で再送');
  retry.type = 'button';
  retry.onclick = () => resumeQueue(settings.open && tokenField.value.trim() || rememberedToken);
  recover.append(retry);
  for (const job of jobs) {
    const title = job.date + ' ' + job.result.year + '年度 ' + subjects[job.result.subject] +
      ' ' + ({paper:'過去問埋め',scores:'過去問・模試',review:'振り返りメモ'})[job.target];
    const line = element('p','',title+' ');
    const link = element('a','','控えを保存');
    link.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({
      date:job.date,target:job.target,result:job.result
    }));
    link.download = 'pending-'+job.id+'.json';
    const remove = element('button','','送信を取り消す');
    remove.type = 'button';
    remove.onclick = async () => {
      if (busy || !confirm(title+' の未送信の記録を削除しますか？ 必要な場合は先に控えを保存してください。')) return;
      await cancel(job);
      receipt.textContent = '';
      await listPending();
    };
    line.append(link,remove);
    recover.append(line);
  }
}

function acknowledge(job) {
  const draft = reviews[examKey(job.result.year,job.result.subject)];
  for (const edit of job.result.reviewEdits || []) {
    if (draft?.[edit.key]) draft[edit.key].before = edit.text;
  }
  if (job.result.reviewEdits?.length) writeStorage(reviewKey,reviews);
}

async function resumeQueue(token, restoring = false) {
  if (busy) return;
  busy = true;
  submitSave.disabled = true;
  forgetButton.disabled = true;
  try {
    const jobs = await pending();
    if (!jobs.length) return;
    const last = jobs.at(-1);
    if (restoring && last.result.year === Number(yearSelect.value) && last.result.subject === activeSubject) {
      dateField.value = last.date;
      form.elements.target.value = last.target;
    }
    await listPending();
    if (!token) throw Error('保存時と同じトークンを入力し「同じ接続で再送」を押してください。');
    receipt.textContent = 'この端末に保存済み。GitHub 未同期。';
    const record = await drain(token, null, acknowledge);
    if (!record) throw Error('未送信の記録は別の接続用です。保存時と同じトークンを使用してください。');
    receipt.textContent = '';
    setText('save-status','送信待ちの記録を Study Atlas に保存しました。');
  } catch (error) {
    setText('save-status','GitHub 未同期。'+error.message);
  } finally {
    await listPending().catch(()=>{});
    busy = false;
    submitSave.disabled = false;
    forgetButton.disabled = false;
  }
}
window.addEventListener('online',()=>resumeQueue(rememberedToken));

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || !rubric) return;
  if (questionViews.some(({ timeInput }) => !timeInput.reportValidity())) return;
  const entered = settings.open ? tokenField.value.trim() : '';
  const token = entered || rememberedToken;
  const date = dateField.value;
  const target = form.elements.target.value;
  const result = tally(rubric, selected, minutes);
  const reviewEdits = pendingReview(result);
  if (target === 'review' && !reviewEdits.length) {
    setText('save-status', '保存する振り返りメモを入力してください。');
    return;
  }
  if (target === 'paper' && reviewEdits.length) {
    setText('save-status', '振り返りメモも保存するには「過去問・模試」を選んでください。メモはこのブラウザーに残っています。');
    return;
  }
  if (!token) {
    settings.open = true;
    setText('save-status', '最初に GitHub 接続設定でトークンを入力してください。');
    tokenField.focus();
    return;
  }
  busy = true;
  const controls = [...form.querySelectorAll('button, input, select')].filter(control => !control.disabled);
  controls.forEach(control => { control.disabled = true; });
  receipt.textContent = '';
  let queued = false;
  setText('save-status', '端末に保存しています。');
  try {
    const job = await enqueue(token, { ...result, reviewEdits }, date, target);
    queued = true;
    receipt.textContent = 'この端末に保存済み。タブを閉じても大丈夫です。' +
      (rememberedToken === token ? '未同期分は次回起動時に再送します。' : '未同期分は次回、同じ接続で再送してください。');
    setText('save-status', 'GitHub 同期中…');
    const record = await drain(token, job, acknowledge);
    if (!record) throw Error('送信待ちの一覧を確認してください。');
    receipt.textContent = '';
    let tokenStatus = '';
    if (entered && form.elements.rememberToken.checked) {
      try {
        await storeToken(token);
        rememberedToken = token;
      } catch {
        tokenStatus = ' このブラウザーにトークンを記憶できませんでした。';
      }
    }
    if (rememberedToken !== token) clearStudyBase();
    tokenField.value = '';
    updateTokenStatus();
    settings.open = false;
    const destination = target === 'paper' ? '過去問埋め' : '過去問・模試';
    const saved = target === 'review' ? '振り返りメモを保存しました。点数は変更していません。' : result.year + '年度 ' + subjects[result.subject] + (reviewEdits.length ? 'の自己採点と振り返りメモを「' : 'の自己採点を「') + destination + '」に保存しました。';
    setText('save-status', saved + (target !== 'review' && record.date && record.date !== date ? ' 記録の日付は既存の ' + record.date + ' です。' : '') + tokenStatus);
  } catch (error) {
    setText('save-status', queued ? 'GitHub 未同期。'+error.message : 'この端末への保存に失敗しました。閉じずに再試行してください。');
  } finally {
    busy = false;
    await listPending().catch(()=>{});
    controls.forEach(control => { control.disabled = false; });
    form.elements.confirmZero.checked = false;
    refreshSaveOptions(rubric && tally(rubric, selected, minutes));
  }
});

for (let year = lastYear; year >= firstYear; year--) {
  const option = element('option', '', year + '年度');
  option.value = year;
  yearSelect.append(option);
}
yearSelect.value = Number.isInteger(view.year) && view.year >= firstYear && view.year <= lastYear ? view.year : lastYear;
if (Object.hasOwn(subjects, view.subject)) activeSubject = view.subject;
try {
  const response = await fetch('./data/rubrics.json?v=english-allocation-20261219-v2');
  if (!response.ok) throw Error('採点基準を読み込めませんでした。ページを再読み込みしてください。');
  rubrics = indexRubrics(await response.json());
  yearSelect.addEventListener('change', setExam);
  for (const button of subjectButtons) {
    button.addEventListener('click', () => {
      activeSubject = button.dataset.subject;
      setExam();
    });
  }
  setExam();
  try {
    rememberedToken = await loadToken();

    updateTokenStatus();
  } catch {
    updateTokenStatus('このブラウザーに保存したトークンを読み込めません。必要なら入力し直してください。');
  }
  await resumeQueue(rememberedToken, true);
  if (rememberedToken) prepareStudyBase(rememberedToken).catch(() => {});
  submitSave.disabled = false;
} catch (error) {
  yearSelect.disabled = true;
  subjectButtons.forEach(button => { button.disabled = true; });
  setText('load-state', error instanceof TypeError ? '採点基準を読み込めませんでした。ページを再読み込みしてください。' : error.message);
}

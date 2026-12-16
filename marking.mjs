export const subjects = { physics: '物理', chemistry: '化学', math: '理系数学', english: '英語' };
export const firstYear = 2000;
export const lastYear = 2026;
export const isScience = subject => subject === 'physics' || subject === 'chemistry';
const questionCounts = { physics: 3, chemistry: 3, math: 6 };

export function examKey(year, subject) {
  return year + ':' + subject;
}

export function indexRubrics(records, { requireAll = true } = {}) {
  if (!Array.isArray(records)) throw Error('採点基準の形式が正しくありません。');
  const index = new Map();
  for (const record of records) {
    const { year, subject, questions, sources } = record;
    const key = examKey(year, subject);
    if (!Number.isInteger(year) || year < firstYear || year > lastYear ||
        !Object.hasOwn(subjects, subject) || index.has(key) ||
        !Array.isArray(questions) || (subject !== 'english' && questions.length !== questionCounts[subject]) ||
        !Array.isArray(sources) || !sources.length) {
      throw Error('採点基準の年度・科目・資料を確認してください（' + key + '）。');
    }
    for (const { name, url } of sources) {
      if (typeof name !== 'string' || !name.trim() || typeof url !== 'string' ||
          !url.startsWith('https://') || !URL.canParse(url)) {
        throw Error('参考資料のリンクが正しくありません（' + key + '）。');
      }
    }
    for (const { label, items } of questions) {
      if (typeof label !== 'string' || !label.trim() || !Array.isArray(items) || !items.length ||
          new Set(items.map(item => item.label)).size !== items.length ||
          items.some(item => typeof item.label !== 'string' || !item.label.trim() ||
            !Number.isInteger(item.points) || item.points < 1 ||
            !Array.isArray(item.partial) || item.partial.some((tier, index) =>
              !Number.isInteger(tier.points) || tier.points < 1 || tier.points >= item.points ||
              (index > 0 && tier.points <= item.partial[index - 1].points) ||
              typeof tier.criterion !== 'string' || !tier.criterion.trim()))) {
        throw Error('小問の採点基準が正しくありません（' + key + '）。');
      }
    }
    if (subject === 'english') {
      const names = questions.map(question => question.atlasName);
      if (names.some((name, i) => typeof name !== 'string' || !/^[1-5][A-Z]?$/.test(name) ||
          (i > 0 && (names[i - 1] >= name || name.startsWith(names[i - 1])))) ||
          [...new Set(names.map(name => name[0]))].join('') !== '12345') {
        throw Error('英語の大問番号を確認してください（' + key + '）。');
      }
    }
    const max = isScience(subject) ? 60 : 120;
    const totals = tally(record, new Map());
    if (totals.max !== max) throw Error('配点の合計が' + max + '点になっていません（' + key + '）。');
    index.set(key, record);
  }
  if (requireAll) {
    for (const subject of Object.keys(subjects)) {
      const end = isScience(subject) ? lastYear : lastYear - 1;
      for (let year = firstYear; year <= end; year++) {
        if (!index.has(examKey(year, subject))) {
          throw Error('登録されていない年度・科目があります（' + examKey(year, subject) + '）。');
        }
      }
    }
  }
  return index;
}

export function itemKey(question, label) {
  return question + ':' + label;
}

export function importMathDraft(rubric, legacy) {
  const marks = new Map(legacy);
  if (rubric.year === 2002) {
    const oldKey = itemKey(5, '(3) 2^n回後に元へ戻る');
    const newKey = itemKey(5, '(3) 2n回後に元へ戻る');
    if (marks.has(oldKey) && !marks.has(newKey)) marks.set(newKey, marks.get(oldKey));
  }
  return importRevisedDraft(rubric, marks);
}

export function importEnglishDraft(rubric, legacy) {
  const marks = new Map(legacy);
  if (rubric.year === 2013) {
    const index = rubric.questions.findIndex(q => q.atlasName === '4B');
    const oldKey = itemKey(index, '(2) 内容説明');
    const newKey = itemKey(index, '(2) 和訳');
    if (marks.has(oldKey) && !marks.has(newKey)) marks.set(newKey, marks.get(oldKey));
  }
  return importRevisedDraft(rubric, marks);
}

export function hasRevisedEnglishRubric(year) {
  return [2000, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2010, 2012, 2013, 2015, 2018, 2019].includes(year);
}

function importRevisedDraft(rubric, legacy) {
  const marks = new Map(legacy);
  // Never silently promote a partial answer to a full solution.
  rubric.questions.forEach(({ items }, index) => {
    for (const item of items) {
      const key = itemKey(index, item.label);
      const score = marks.get(key);
      if (Number.isInteger(score) && score >= item.points) marks.set(key, item.points - 1);
    }
  });
  return restoreSelection(rubric, marks);
}

export function restoreSelection(rubric, previous) {
  const selected = new Map();
  rubric.questions.forEach(({ items }, index) => {
    for (const item of items) {
      const key = itemKey(index, item.label);
      const mark = previous.get(key);
      if (mark === true || (Number.isInteger(mark) && mark > 0 && mark < item.points)) selected.set(key, mark);
    }
  });
  return selected;
}

export function tally(rubric, selected, minutes = []) {
  const questions = rubric.questions.map((question, index) => {
    const items = question.items.map(item => {
      const mark = selected.get(itemKey(index, item.label));
      return {
        name: item.label,
        max: item.points,
        score: mark === true ? item.points : (mark ?? 0),
        ...(item.section ? { section: item.section } : {})
      };
    });
    return {
      name: isScience(rubric.subject) ? subjects[rubric.subject] + (index + 1) : question.atlasName ?? String(index + 1),
      max: items.reduce((sum, item) => sum + item.max, 0),
      score: items.reduce((sum, item) => sum + item.score, 0),
      items,
      ...(Number.isSafeInteger(minutes[index]) && minutes[index] > 0 ? { minutes: minutes[index] } : {})
    };
  });
  return {
    year: rubric.year,
    subject: rubric.subject,
    ...(rubric.englishQ5Revision === true ? { englishQ5Revision: true } : {}),
    max: questions.reduce((sum, question) => sum + question.max, 0),
    score: questions.reduce((sum, question) => sum + question.score, 0),
    marked: questions.reduce((sum, question) => sum + question.items.filter(item => item.score === item.max).length, 0),
    partial: questions.reduce((sum, question) => sum + question.items.filter(item => item.score > 0 && item.score < item.max).length, 0),
    count: questions.reduce((sum, question) => sum + question.items.length, 0),
    questions
  };
}

export function localDate(now = new Date()) {
  const pad = number => String(number).padStart(2, '0');
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
}

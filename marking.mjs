export const subjects = { physics: '物理', chemistry: '化学' };
export const firstYear = 2000;
export const lastYear = 2026;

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
        !Array.isArray(questions) || questions.length !== 3 ||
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
            !Number.isInteger(item.points) || item.points < 1)) {
        throw Error('小問の採点基準が正しくありません（' + key + '）。');
      }
    }
    if (tally(record, new Set()).max !== 60) throw Error('配点の合計が60点になっていません（' + key + '）。');
    index.set(key, record);
  }
  if (requireAll && index.size !== (lastYear - firstYear + 1) * Object.keys(subjects).length) {
    throw Error('登録されていない年度・科目があります。');
  }
  return index;
}

export function itemKey(question, label) {
  return question + ':' + label;
}

export function tally(rubric, selected) {
  const questions = rubric.questions.map((question, index) => {
    const items = question.items.map(item => ({
      name: item.label,
      max: item.points,
      score: selected.has(itemKey(index, item.label)) ? item.points : 0,
      ...(item.section ? { section: item.section } : {})
    }));
    return {
      name: subjects[rubric.subject] + (index + 1),
      max: items.reduce((sum, item) => sum + item.max, 0),
      score: items.reduce((sum, item) => sum + item.score, 0),
      items
    };
  });
  return {
    year: rubric.year,
    subject: rubric.subject,
    max: questions.reduce((sum, question) => sum + question.max, 0),
    score: questions.reduce((sum, question) => sum + question.score, 0),
    marked: questions.reduce((sum, question) => sum + question.items.filter(item => item.score > 0).length, 0),
    count: questions.reduce((sum, question) => sum + question.items.length, 0),
    questions
  };
}

export function localDate(now = new Date()) {
  const pad = number => String(number).padStart(2, '0');
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
}

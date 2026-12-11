/**
 * AISA Sub Plan Builder — Google Apps Script web app.
 *
 * Files in this project: Code.gs (this file), Index.html, appsscript.json.
 * One-time setup (see SETUP.md):
 *   1. Run setup() once from the editor to create the Lesson Bank sheet.
 *   2. Project Settings → Script properties → add ANTHROPIC_API_KEY.
 *   3. Deploy → New deployment → Web app.
 */

const DEFAULT_MODEL = 'claude-opus-5-5';
const SHEET_NAME = 'Lessons';
const CHUNK = 45000;            // Sheets cells hold 50,000 characters; JSON is split across columns
const JSON_COLS = 6;            // up to ~270k characters of lesson data
const HTML_COLS = 4;            // up to ~180k characters of edited plan HTML
const META = ['id', 'created', 'updated', 'owner', 'teacher', 'grade', 'topic', 'title', 'format', 'lessonDate', 'classes'];
const HEAD = META.concat(range_(JSON_COLS).map(i => 'json' + (i + 1)), range_(HTML_COLS).map(i => 'html' + (i + 1)));
const AGES = { 6: '11–12', 7: '12–13', 8: '13–14' };

function range_(n) { return Array.from({ length: n }, (_, i) => i); }
function props_() { return PropertiesService.getScriptProperties(); }
function me_() { try { return (Session.getActiveUser().getEmail() || '').toLowerCase(); } catch (e) { return ''; } }

/* ---------------- web app ---------------- */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('AISA Sub Plan Builder')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Run once from the Apps Script editor. Creates (or reuses) the Lesson Bank spreadsheet. */
function setup() {
  let ss = null;
  const id = props_().getProperty('SHEET_ID');
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) { try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; } }
  if (!ss) ss = SpreadsheetApp.create('AISA Sub Plan Lesson Bank');
  props_().setProperty('SHEET_ID', ss.getId());
  sheet_();
  Logger.log('Lesson bank ready: ' + ss.getUrl());
  Logger.log(props_().getProperty('ANTHROPIC_API_KEY') ? 'API key found.' : 'Next: add ANTHROPIC_API_KEY in Project Settings → Script properties.');
}

function sheet_() {
  const id = props_().getProperty('SHEET_ID');
  if (!id) throw new Error('The lesson bank is not set up yet. Ask the admin to run setup() in the Apps Script editor.');
  const ss = SpreadsheetApp.openById(id);
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Info the page needs at load. */
function getContext() {
  return { email: me_(), aiReady: !!props_().getProperty('ANTHROPIC_API_KEY'), bankReady: !!props_().getProperty('SHEET_ID') };
}

/* ---------------- Claude ---------------- */
function cleanForm_(f) {
  f = f || {};
  const s = (v, n) => String(v == null ? '' : v).slice(0, n).trim();
  const grade = [6, 7, 8].indexOf(Number(f.grade)) >= 0 ? Number(f.grade) : 7;
  const len = Math.min(90, Math.max(30, Number(f.len) || 50));
  const groups = Math.min(8, Math.max(3, Number(f.groups) || 6));
  const taught = (Array.isArray(f.taught) ? f.taught : []).slice(0, 7).map(t => s(t, 40));
  return { grade, len, groups, taught, topic: s(f.topic, 200), fmt: s(f.fmt, 60) || 'any', focus: s(f.focus, 1500) };
}

function callClaude_(prompt, effort) {
  const key = props_().getProperty('ANTHROPIC_API_KEY');
  if (!key) return { error: 'no_key' };
  const model = props_().getProperty('MODEL') || DEFAULT_MODEL;
  let res;
  try {
    res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      headers: {
        'x-api-key': key,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01'
      },
      payload: JSON.stringify({
        model: model,
        max_tokens: 16000,
        output_config: { effort: effort || 'medium' },
        fallbacks: 'default',
        messages: [{ role: 'user', content: prompt }]
      })
    });
  } catch (e) {
    return { error: /timeout|timed out/i.test(String(e)) ? 'timeout' : 'network', message: String(e).slice(0, 300) };
  }
  const code = res.getResponseCode();
  let body = {};
  try { body = JSON.parse(res.getContentText()); } catch (e) { return { error: 'api_' + code }; }
  if (code !== 200) return { error: code === 429 || code === 529 ? 'busy' : 'api_' + code, message: body.error && body.error.message };
  if (body.stop_reason === 'refusal') return { error: 'refusal' };
  const text = (body.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  try { return { data: parseJSON_(text) }; }
  catch (e) { return { error: body.stop_reason === 'max_tokens' ? 'too_long' : 'bad_json' }; }
}

function parseJSON_(t) {
  t = String(t).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
}

/** Step 1: the lesson plan (everything except slides). */
function generatePlan(form) {
  const f = cleanForm_(form);
  if (!f.topic) return { error: 'no_topic' };
  const prompt = `You are an expert, creative middle-school science teacher at the American International School in Abu Dhabi (AISA), writing a SUBSTITUTE lesson plan.
Grade: ${f.grade} (students aged ${AGES[f.grade]}). Topic: "${f.topic}". Period length: ${f.len} minutes. Groups: ${f.groups}.
Activity style: ${f.fmt === 'any' ? 'choose the most fun format for this topic (e.g. whodunnit mystery, escape room, courtroom trial, game show, detective case files)' : f.fmt}.
Classes taking this lesson: ${f.taught.join(', ') || 'none listed'}.
${f.focus ? 'Prior learning / standards from the teacher: ' + f.focus : ''}
Requirements:
- Fun, game-like, pitched precisely at Grade ${f.grade} level, accurate science, aligned to NGSS middle-school standards (give real codes).
- ZERO or near-zero prep: only whiteboard, markers, scrap paper, projector. No printing beyond this plan, no lab equipment, no devices required.
- A substitute who is NOT a science teacher must be able to run it: clear read-aloud script and a teacher answer key.
- Culturally appropriate for a school in the UAE; use diverse names including Arabic names.
- Pacing blocks must add up to exactly ${f.len} minutes and end with a brain break + exit check.
- The activity board must have exactly ${f.groups} rows, one per group, each with a clue/challenge students see and an answer key only the sub sees.
- You may use **bold** and *italic* inside strings. No other markup.
Return ONLY valid JSON (no code fences) with this shape:
{"title":"catchy lesson title","subtitle":"short descriptor e.g. Whodunnit Review Lesson","format":"format name","groups_label":"e.g. ${f.groups} Tables","groups_sub":"e.g. 1 clue per group","materials":"Zero Prep","materials_sub":"e.g. Whiteboard + scrap paper","standards":"NGSS codes","standards_label":"short label e.g. Term 2 Review",
"overview":"2-3 sentence description of the lesson and the science it covers","objectives":["3 student-friendly 'I can' statements"],
"pacing":[{"time":"00–05 Min","title":"block name","body":"what the sub does"}],
"read_aloud":"60-second dramatic hook script for the sub to read aloud",
"board":{"heading":"section heading e.g. ${f.groups}-Group Clue Board & Teacher Answer Key","intro":"how to hand out rows","columns":["Group","4 column headers in total, last one is the teacher key"],"rows":[["Table 1","...","...","..."]]},
"brain_break":[{"name":"activity name (2 mins)","body":"instructions"}],"exit_ticket":"one-sentence exit check prompt","exit_answer":"model answer",
"sub_tips":["3-4 topic-specific tips for the sub, e.g. common misconceptions and how to respond"]}`;
  const r = callClaude_(prompt, 'medium');
  return r.error ? r : { plan: r.data };
}

/** Step 2: student-facing slides that match the plan. */
function generateSlides(form, plan) {
  const f = cleanForm_(form);
  const p = plan || {};
  const brief = JSON.stringify({ title: p.title, format: p.format, read_aloud: p.read_aloud, pacing: p.pacing, board: p.board && { columns: p.board.columns, rows: p.board.rows }, brain_break: p.brain_break, exit_ticket: p.exit_ticket }).slice(0, 30000);
  const prompt = `Make the student-facing slide deck for this Grade ${f.grade} science substitute lesson (students aged ${AGES[f.grade]}), which a substitute teacher projects in order.
Lesson plan JSON:
${brief}
Rules: 10-14 slides. Order: title slide, today's mission, how it works / rules, the hook, one slide per group's clue or challenge (show only what students see: NEVER include the teacher answer key or verdicts), a work-time timer slide, reveal/discussion prompts, a key-idea recap, brain break, exit check. Keep bullets short (max 6 per slide, max 14 words each). You may use **bold** inside strings.
Return ONLY valid JSON (no code fences): {"slides":[{"layout":"title|content|big","title":"...","bullets":["short lines"],"big":"only for layout big: one big statement or question","notes":"what the sub says"}]}`;
  const r = callClaude_(prompt, 'low');
  if (r.error) return r;
  return { slides: Array.isArray(r.data.slides) ? r.data.slides : [] };
}

/* ---------------- lesson bank ---------------- */
// Each stored piece starts with '~' so Sheets never reads it as a number, date or formula.
function chunks_(s, n) { s = s || ''; return range_(n).map(i => { const c = s.slice(i * CHUNK, (i + 1) * CHUNK); return c ? '~' + c : ''; }); }
function unchunk_(cells) { return cells.map(c => String(c || '').replace(/^~/, '')).join(''); }
function rowIndex_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

/** Save a new lesson (no id) or update one you own. Returns the stored summary. */
function saveLesson(lesson, editedHtml) {
  const json = JSON.stringify(lesson || {});
  if (json.length > CHUNK * JSON_COLS) throw new Error('This lesson is too large to save.');
  const html = String(editedHtml || '');
  if (html.length > CHUNK * HTML_COLS) throw new Error('The edited plan is too large to save.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(), now = new Date().toISOString(), owner = me_(), m = (lesson && lesson.meta) || {};
    let id = lesson && lesson.bankId, row = id ? rowIndex_(sh, id) : -1, created = now;
    if (row > 0) {
      const cur = sh.getRange(row, 1, 1, META.length).getValues()[0];
      if (cur[3] && owner && String(cur[3]).toLowerCase() !== owner) { row = -1; id = null; }   // not yours: save as a copy
      else created = cur[1] instanceof Date ? cur[1].toISOString() : String(cur[1] || now);
    }
    if (row < 0) { id = Utilities.getUuid(); lesson.bankId = id; }
    const classes = (m.periods || []).filter(p => p.cls).map(p => 'P' + p.p + ' ' + p.cls).join(', ');
    const values = [id, created, now, owner, m.teacher || '', m.grade || '', m.topic || '', lesson.title || '', lesson.format || '', m.date || '', classes]
      .concat(chunks_(JSON.stringify(lesson), JSON_COLS), chunks_(html, HTML_COLS));
    if (row < 0) row = sh.getLastRow() + 1;
    // Plain text format: keeps dates as typed and stops text like "=..." being read as a formula.
    sh.getRange(row, 1, 1, HEAD.length).setNumberFormat('@').setValues([values]);
    return summary_(values);
  } finally { lock.releaseLock(); }
}

function summary_(r) {
  const o = {};
  META.forEach((k, i) => { o[k] = r[i] instanceof Date ? r[i].toISOString() : r[i]; });
  o.mine = !!o.owner && o.owner === me_();
  return o;
}

/** All lessons, newest first (metadata only). */
function listLessons() {
  const sh = sheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, META.length).getValues()
    .filter(r => r[0]).map(summary_)
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

function getLesson(id) {
  const sh = sheet_(), row = rowIndex_(sh, id);
  if (row < 0) throw new Error('That lesson was not found. It may have been deleted.');
  const r = sh.getRange(row, 1, 1, HEAD.length).getValues()[0];
  const json = unchunk_(r.slice(META.length, META.length + JSON_COLS));
  const html = unchunk_(r.slice(META.length + JSON_COLS));
  const lesson = JSON.parse(json);
  lesson.bankId = r[0];
  return { lesson: lesson, editedHtml: html, summary: summary_(r) };
}

function deleteLesson(id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = sheet_(), row = rowIndex_(sh, id);
    if (row < 0) return true;
    const owner = String(sh.getRange(row, 4).getValue()).toLowerCase();
    if (owner && owner !== me_()) throw new Error('Only the teacher who saved this lesson can delete it.');
    sh.deleteRow(row);
    return true;
  } finally { lock.releaseLock(); }
}

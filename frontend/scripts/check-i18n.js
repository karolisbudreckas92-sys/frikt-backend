#!/usr/bin/env node
/**
 * Checks the texts of the app. Run it before every build:   npm run check:i18n
 *
 *  1. Every language file (src/i18n/*.json) has the same texts as English, with the same
 *     {{variables}} and <tags>, and none is empty.
 *  2. Every t('some.key') in the code exists.
 *  3. No user-facing English is written straight into the screens (JSX text, placeholders,
 *     labels, Alert and toast messages...). The admin panel and the legal texts are left in
 *     English on purpose.
 *  4. Texts nobody uses any more are listed (npm run check:i18n -- --prune removes them).
 *
 * Exit code 1 if something is wrong.
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const I18N_DIR = path.join(ROOT, 'src', 'i18n');
const BASE = 'en';
const PRUNE = process.argv.includes('--prune');

// Left in English on purpose (owner-only panel, legal text) or not text at all
const SKIP_FILES = /(^|\/)(admin\.tsx|components\/admin\/|privacy-policy\.tsx|terms\.tsx|i18n\/|theme\/)/;
// Names, URLs and symbols that are the same in every language
const SAME_EVERYWHERE = /^(frikt(\.com\/?)?|FRIKT|WhatsApp|Instagram|QR|Apple|Google|OK)$/i;
// Props whose value is text a person reads
const TEXT_PROPS = new Set(['placeholder', 'title', 'label', 'accessibilityLabel', 'accessibilityHint', 'headerTitle', 'alt',
  'subtitle', 'description', 'message', 'text', 'emptyTitle', 'emptyText', 'cta', 'hint', 'confirmText', 'cancelText', 'buttonText',
  'helperText', 'errorText', 'tabBarLabel', 'headerBackTitle', 'heading', 'body', 'caption', 'footer', 'header', 'sectionTitle',
  'actionLabel', 'actionTitle', 'emptyMessage', 'tip', 'note', 'info', 'dialogTitle']);
// Calls whose string arguments a person reads
const TEXT_CALLS = /^(Alert\.alert|alert|showToast|Toast\.show|setError|setNameError|setMessage|setStatus|Share\.share|showActionSheet|window\.confirm|confirm)$/;

let errors = 0;
const fail = (msg) => { errors++; console.error('  ✗ ' + msg); };
const warn = (msg) => console.warn('  ! ' + msg);

// ---------- 1. language files ----------
const languages = fs.readdirSync(I18N_DIR).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', ''));
const files = {};
for (const l of languages) files[l] = JSON.parse(fs.readFileSync(path.join(I18N_DIR, l + '.json'), 'utf8'));
const flatten = (o, prefix = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) typeof v === 'object' && v ? flatten(v, prefix + k + '.', out) : (out[prefix + k] = v);
  return out;
};
const flat = Object.fromEntries(languages.map((l) => [l, flatten(files[l])]));
const PLURAL = /_(zero|one|two|few|many|other)$/;
const baseOf = (key) => key.replace(PLURAL, '');
const tokens = (s) => [...String(s).matchAll(/\{\{\s*\w+\s*\}\}|<\/?\w+>/g)].map((m) => m[0].replace(/\s+/g, '')).sort().join(' ');

console.log(`Languages: ${languages.join(', ')} · ${Object.keys(flat[BASE]).length} texts in ${BASE}`);
const baseKeys = new Set(Object.keys(flat[BASE]).map(baseOf));
for (const l of languages) {
  const keys = flat[l];
  for (const [k, v] of Object.entries(keys)) if (typeof v !== 'string' || !v.trim()) fail(`${l}: "${k}" is empty`);
  if (l === BASE) continue;
  const mine = new Set(Object.keys(keys).map(baseOf));
  for (const k of baseKeys) if (!mine.has(k)) fail(`${l}: missing "${k}" (English: ${JSON.stringify(Object.entries(flat[BASE]).find(([x]) => baseOf(x) === k)[1])})`);
  for (const k of mine) if (!baseKeys.has(k)) fail(`${l}: "${k}" does not exist in ${BASE}`);
  for (const [k, v] of Object.entries(keys)) {
    const en = flat[BASE][k] ?? flat[BASE][baseOf(k) + '_other'] ?? flat[BASE][baseOf(k) + '_one'];
    if (en !== undefined && tokens(en) !== tokens(v)) fail(`${l}: "${k}" has other {{variables}}/<tags> than English: ${tokens(en)} vs ${tokens(v)}`);
  }
}

// ---------- 2 + 3. the code ----------
const sources = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (['node_modules', '.expo', 'assets', 'scripts'].includes(name) || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/\.tsx?$/.test(name) && !name.endsWith('.d.ts')) sources.push(full);
  }
})(ROOT);

const usedLiterals = new Set();
const usedPrefixes = new Set();
const looksLikeText = (s) => {
  const t = s.trim();
  if (t.length < 2 || !/[A-Za-z]{2,}/.test(t)) return false;
  if (SAME_EVERYWHERE.test(t)) return false;
  if (/^(https?:|\/|#|\.|@|[a-z]+:\/\/|[\w.-]+\.(png|jpg|jpeg|svg|ttf|json|gif|webp))/i.test(t)) return false;
  if (/^[a-z]+(-[a-z0-9]+)+$/.test(t) || /^[a-z][a-zA-Z0-9]*$/.test(t) || /^[A-Z_0-9]+$/.test(t)) return false; // ids, kebab-case, CONSTANTS
  return /\s/.test(t) || /^[A-Z][a-z]+/.test(t);
};

for (const file of sources) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const checkText = !SKIP_FILES.test(rel);
  const where = (node) => `${rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const lines = src.split('\n');
  // A line (or the one above it) with "i18n-ignore" is left alone: text that is the same in every language
  const ignored = (node) => { const n = sf.getLineAndCharacterOfPosition(node.getStart()).line; return /i18n-ignore/.test(lines[n] || '') || /i18n-ignore/.test(lines[n - 1] || ''); };
  const flag = (node, what) => { if (!ignored(node)) fail(`${where(node)} has text in English written in the code (${what}): use t('...')`); };
  const isEnglish = (node, text) => { if (!checkText || !looksLikeText(text)) return false; return true; };

  (function visit(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      usedLiterals.add(node.text);
      const p = node.parent;
      if (isEnglish(node, node.text)) {
        if (ts.isJsxAttribute(p) && TEXT_PROPS.has(p.name.getText())) flag(node, `${p.name.getText()}="${node.text}"`);
        else if (ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent) && TEXT_PROPS.has(p.parent.name.getText())) flag(node, `"${node.text}"`);
        else if (ts.isPropertyAssignment(p) && p.initializer === node && TEXT_PROPS.has(p.name.getText())) flag(node, `${p.name.getText()}: "${node.text}"`);
        else if (ts.isCallExpression(p) && TEXT_CALLS.test(p.expression.getText())) flag(node, `"${node.text}"`);
        else if ((ts.isConditionalExpression(p) && p.condition !== node) || (ts.isBinaryExpression(p) && ['||', '??', '&&'].includes(p.operatorToken.getText()) && p.right === node)) {
          let q = p;
          while (q.parent && (ts.isConditionalExpression(q.parent) || ts.isParenthesizedExpression(q.parent) || (ts.isBinaryExpression(q.parent) && ['||', '??', '&&'].includes(q.parent.operatorToken.getText())))) q = q.parent;
          const qp = q.parent;
          if (ts.isJsxExpression(qp) || (ts.isCallExpression(qp) && TEXT_CALLS.test(qp.expression.getText())) || (ts.isPropertyAssignment(qp) && TEXT_PROPS.has(qp.name.getText()))) flag(node, `"${node.text}"`);
        }
      }
    } else if (ts.isTemplateExpression(node)) {
      usedPrefixes.add(node.head.text);
      const text = node.head.text + node.templateSpans.map((s) => s.literal.text).join(' ');
      const p = node.parent;
      if (checkText && /[A-Za-z]{3,}/.test(text) && !/^(\/|https?:|whatsapp:)/.test(node.head.text)) {
        const asText = (ts.isCallExpression(p) && TEXT_CALLS.test(p.expression.getText())) || (ts.isJsxExpression(p) && !ts.isJsxAttribute(p.parent))
          || (ts.isPropertyAssignment(p) && TEXT_PROPS.has(p.name.getText())) || (ts.isJsxExpression(p) && ts.isJsxAttribute(p.parent) && TEXT_PROPS.has(p.parent.name.getText()));
        if (asText && /\s/.test(text.trim())) flag(node, '`' + text.replace(/\s+/g, ' ').slice(0, 50) + '`');
      }
    } else if (ts.isJsxText(node) && checkText) {
      const t = node.getText().replace(/\s+/g, ' ').trim();
      if (/[A-Za-z]{2,}/.test(t) && !SAME_EVERYWHERE.test(t) && !/^[^A-Za-z]*$/.test(t)) flag(node, `"${t.slice(0, 50)}"`);
    }
    ts.forEachChild(node, visit);
  })(sf);
}

// Keys used in t('...') / i18nKey="..." that do not exist
const exists = (key) => key in flat[BASE] || [...Object.keys(flat[BASE])].some((k) => baseOf(k) === key);
for (const file of sources) {
  const rel = path.relative(ROOT, file).replace(/\\/g, '/');
  if (rel.startsWith('src/i18n/')) continue;
  const src = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  (function visit(node) {
    if (ts.isCallExpression(node) && /(^|\.)t$/.test(node.expression.getText()) && node.arguments.length) {
      const a = node.arguments[0];
      if ((ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) && !exists(a.text)) fail(`${rel}:${sf.getLineAndCharacterOfPosition(a.getStart()).line + 1} uses t('${a.text}') but that text does not exist in ${BASE}.json`);
    }
    if (ts.isJsxAttribute(node) && node.name.getText() === 'i18nKey' && node.initializer && ts.isStringLiteral(node.initializer) && !exists(node.initializer.text)) {
      fail(`${rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1} uses i18nKey="${node.initializer.text}" but that text does not exist in ${BASE}.json`);
    }
    ts.forEachChild(node, visit);
  })(sf);
}

// ---------- 4. texts nobody uses ----------
const unused = [...baseKeys].filter((k) => !usedLiterals.has(k) && ![...usedPrefixes].some((p) => p && k.startsWith(p)));
if (unused.length) {
  if (PRUNE) {
    for (const l of languages) {
      const prune = (o, prefix = '') => {
        for (const k of Object.keys(o)) {
          if (typeof o[k] === 'object') { prune(o[k], prefix + k + '.'); if (!Object.keys(o[k]).length) delete o[k]; }
          else if (unused.includes(baseOf(prefix + k))) delete o[k];
        }
      };
      prune(files[l]);
      fs.writeFileSync(path.join(I18N_DIR, l + '.json'), JSON.stringify(files[l], null, 2) + '\n');
    }
    console.log(`Removed ${unused.length} texts nobody uses.`);
  } else {
    warn(`${unused.length} texts are not used by any screen (npm run check:i18n -- --prune removes them):`);
    unused.slice(0, 25).forEach((k) => warn('  ' + k));
  }
}

if (errors) {
  console.error(`\n${errors} problem${errors === 1 ? '' : 's'} found.`);
  process.exit(1);
}
console.log('\nAll texts are in place in every language.');

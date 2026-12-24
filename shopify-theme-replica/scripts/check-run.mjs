import { readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {validateMedia} from './check-media.mjs';

// Local report consistency only. Does not contact Shopify or certify screenshots.
const phases = {
  capture: ['scope', 'reuse', 'source', 'media'],
  predeploy: ['identity', 'backup', 'editability', 'preflight'],
  delivery: ['readback', 'visual', 'interaction', 'responsive', 'binding', 'channel', 'entry', 'editor', 'regression'],
};
const optional = new Set(['interaction', 'binding', 'channel']);
const pending = () => ({ status: 'pending', evidence: [], reason: '' });
export function initialReport() {
  return {
    version: 2, kind: 'product', mode: 'apply', authorization: '',
    mediaContract: 'media-contract.json',
    expected: { shop: '', themeId: '', role: '', productId: '', templateSuffix: '' },
    observed: {},
    checks: Object.fromEntries(Object.values(phases).flat().map(key => [key, pending()])),
    sections: [], // Each: {id, source:check, visual:check, interaction:check}
    geometry: [], // Each: {id, viewport:[w,h], expectedWidth, actualWidth, tolerance, centered, left, right}
    differences: [], // Each: {id, required:true, resolved:false}
    delivery: { productStatus: '', publishedOnChannel: null, expectedPublishedOnChannel: null,
      channelId: '', viewUrl: '', editorUrl: '', renderedVersion: '' },
  };
}
export async function validateReport(report, baseDir, stage = 'delivery') {
  const issues = [];
  if (!(stage in phases)) return ['Unknown stage'];
  const index = Object.keys(phases).indexOf(stage);
  const deployed = index === 2;
  const add = message => issues.push(message);
  if (![1,2].includes(report.version)) add('Unsupported report version');
  if(report.version===2){
    try{if(typeof report.mediaContract!=='string'||path.isAbsolute(report.mediaContract))throw Error();const mediaPath=path.resolve(baseDir,report.mediaContract);if(path.relative(baseDir,mediaPath).startsWith('..'))throw Error();const media=JSON.parse(await readFile(mediaPath,'utf8'));issues.push(...await validateMedia(media,path.dirname(mediaPath),stage));}
    catch{add('mediaContract: missing or invalid contract file');}
  }
  if (!['product', 'theme'].includes(report.kind)) add('kind must be product or theme');
  if (!['preview', 'apply', 'publish'].includes(report.mode)) add('mode must be preview, apply or publish');
  if (!report.authorization?.trim()) add('authorization: record the current user instruction');
  const check = async (key, value, allowNA = false) => {
    if (value?.status === 'not_applicable' && allowNA && value.reason?.trim()) return;
    if (value?.status !== 'pass') { add(`${key}: required check not passed`); return; }
    if (!Array.isArray(value.evidence) || !value.evidence.length) { add(`${key}: missing evidence`); return; }
    for (const file of value.evidence) {
      if (typeof file !== 'string' || !file.trim() || path.isAbsolute(file)) {
        add(`${key}: use relative evidence paths`); continue;
      }
      try {
        const info = await stat(path.resolve(baseDir, file));
        if (!info.isFile() || !info.size) add(`${key}: empty or non-file evidence`);
      } catch { add(`${key}: evidence file missing`); }
    }
  };
  for (const phase of Object.keys(phases).slice(0, index + 1)) {
    for (const key of phases[phase]) {
      await check(key, report.checks?.[key], optional.has(key) &&
        (key === 'interaction' || report.kind === 'theme' || (key === 'binding' && report.mode === 'preview')));
    }
  }
  if (!Array.isArray(report.sections) || !report.sections.length) add('sections: source component inventory required');
  const seen = new Set();
  for (const section of report.sections ?? []) {
    if (!section.id || seen.has(section.id)) add('sections: missing or duplicate id');
    seen.add(section.id);
    await check(`section:${section.id}:source`, section.source);
    if (deployed) {
      await check(`section:${section.id}:visual`, section.visual);
      await check(`section:${section.id}:interaction`, section.interaction, true);
    }
  }
  if (index >= 1) {
    const keys = ['shop', 'themeId', 'role'];
    if (report.kind === 'product') keys.push('productId');
    for (const key of keys) {
      if (!String(report.expected?.[key] ?? '').trim() ||
        report.expected[key] !== report.observed?.[key]) add(`identity:${key}: missing or different target`);
    }
    if (deployed && report.kind === 'product' && report.mode !== 'preview' && (typeof report.expected?.templateSuffix !== 'string' ||
      report.expected.templateSuffix !== report.observed?.templateSuffix)) add('identity:templateSuffix: missing or different binding');
  }
  if (deployed) {
    const facts = report.delivery ?? {};
    for (const key of ['viewUrl', 'editorUrl']) {
      try { if (new URL(facts[key]).protocol !== 'https:') throw Error(); }
      catch { add(`delivery:${key}: valid HTTPS URL required`); }
    }
    if (!facts.renderedVersion?.trim()) add('delivery: rendered version evidence required');
    if (report.kind === 'product') {
      if (!['ACTIVE', 'DRAFT', 'ARCHIVED', 'UNLISTED'].includes(facts.productStatus)) add('delivery: missing product status');
      if (!facts.channelId || typeof facts.publishedOnChannel !== 'boolean') add('delivery: channel publication fact required');
      if (report.mode === 'publish' && (facts.productStatus !== 'ACTIVE' || facts.publishedOnChannel !== true)) add('delivery: authorized publication incomplete');
      if (report.mode !== 'publish' && (typeof facts.expectedPublishedOnChannel !== 'boolean' ||
        facts.publishedOnChannel !== facts.expectedPublishedOnChannel)) add('delivery: existing channel state not preserved');
      if (report.mode === 'publish') {
        try {
          const url = new URL(facts.viewUrl);
          if (url.hostname.endsWith('.shopifypreview.com') || /preview|products_preview/.test(url.pathname) ||
            [...url.searchParams.keys()].some(key => /preview|^view$/.test(key))) add('delivery: normal product URL required');
        } catch { /* Already reported as invalid URL. */ }
      }
    }
    if (!Array.isArray(report.geometry)) add('geometry must be an array');
    for (const row of report.geometry ?? []) {
      const values = [row.expectedWidth, row.actualWidth, row.tolerance, ...(row.viewport ?? [])];
      if (row.viewport?.length !== 2 || values.some(n => !Number.isFinite(n) || n < 0) || row.expectedWidth <= 0) {
        add(`geometry:${row.id}: invalid measurement`); continue;
      }
      if (Math.abs(row.expectedWidth - row.actualWidth) > row.tolerance) add(`geometry:${row.id}: width differs from source rule`);
      if (row.centered && (!Number.isFinite(row.left) || !Number.isFinite(row.right) ||
        Math.abs(row.left - row.right) > row.tolerance)) add(`geometry:${row.id}: unequal expected centered gutters`);
    }
  }
  if (!Array.isArray(report.differences)) add('differences must be an array');
  for (const difference of report.differences ?? []) {
    if (difference.required !== false && difference.resolved !== true) add(`difference:${difference.id}: unresolved`);
  }
  return issues;
}

async function main(args) {
  if (args[0] === '--init' && args[1]) {
    await writeFile(args[1], JSON.stringify(initialReport(), null, 2) + '\n', { flag: 'wx' });
    console.log('Created pending report; no store contacted.'); return;
  }
  if (!args[0]) throw Error('Usage: check-run.mjs --init report.json | report.json [--stage capture|predeploy|delivery]');
  const stageIndex = args.indexOf('--stage');
  const report = JSON.parse(await readFile(args[0], 'utf8'));
  const issues = await validateReport(report, path.dirname(path.resolve(args[0])), stageIndex < 0 ? 'delivery' : args[stageIndex + 1]);
  if (issues.length) { console.error(issues.join('\n')); process.exitCode = 1; }
  else console.log('Local report consistency passed; actual evidence still requires review.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(() => { console.error('Unable to process report (invalid input, missing file or existing init target).'); process.exitCode = 1; });
}

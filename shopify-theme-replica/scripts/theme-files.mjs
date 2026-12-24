// Portable, dependency-free readback and partial local preflight. No store mutations.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

export const parseThemeJson = text => JSON.parse(text.replace(/^\uFEFF/, '').replace(/^\s*\/\*[\s\S]*?\*\//, ''));
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])])) : value;
export function sameThemeFile(name, a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (name.endsWith('.json')) return JSON.stringify(stable(parseThemeJson(a))) === JSON.stringify(stable(parseThemeJson(b)));
  return a.replaceAll('\r\n', '\n').trim() === b.replaceAll('\r\n', '\n').trim();
}
export function changedThemeFiles(expected, current) {
  return Object.keys(expected).filter(name => !sameThemeFile(name, expected[name], current[name]));
}
export async function readThemeFiles(request, themeId, names, fetchImpl = fetch) {
  const result = {};
  for (let i = 0; i < names.length; i += 40) {
    const data = await request('query($id:ID!,$n:[String!]!){theme(id:$id){files(first:50,filenames:$n){nodes{filename body{...on OnlineStoreThemeFileBodyText{content}...on OnlineStoreThemeFileBodyUrl{url}}}}}}', {id:themeId,n:names.slice(i,i+40)});
    if (!data.theme) throw Error('THEME_NOT_FOUND');
    for (const file of data.theme.files.nodes) {
      if (typeof file.body?.content === 'string') result[file.filename] = file.body.content;
      else if (file.body?.url) {
        const response = await fetchImpl(file.body.url, {signal:AbortSignal.timeout(45000)});
        if (!response.ok) throw Error('THEME_BODY_HTTP_' + response.status);
        result[file.filename] = await response.text();
      } else throw Error('UNSUPPORTED_THEME_BODY');
    }
  }
  return result;
}
export function validateSettings(settings = [], label = 'settings') {
  const errors = [], ids = new Set();
  for (const s of settings) {
    if (s.id && ids.has(s.id)) errors.push(label + ': duplicate id ' + s.id);
    if (s.id) ids.add(s.id);
    if (s.type === 'range') {
      const step = s.step ?? 1, count = (s.max - s.min) / step;
      if (![s.min,s.max,step].every(Number.isFinite) || step <= 0 || count <= 0 || count > 100 + 1e-8 || Math.abs(count-Math.round(count)) > 1e-7)
        errors.push(label + ': invalid range/over 101 values ' + s.id);
      if (s.default !== undefined && (!Number.isFinite(s.default) || s.default < s.min || s.default > s.max || Math.abs((s.default-s.min)/step-Math.round((s.default-s.min)/step)) > 1e-7))
        errors.push(label + ': invalid range default ' + s.id);
    }
    if (s.type === 'select') {
      const values = (s.options ?? []).map(o => o.value);
      if (!values.length || values.some(v => typeof v !== 'string') || new Set(values).size !== values.length)
        errors.push(label + ': invalid select options ' + s.id);
      if (s.default !== undefined && !values.includes(s.default)) errors.push(label + ': invalid select default ' + s.id);
    }
  }
  return errors;
}
export async function preflight(root) {
  const files = {};
  for (const folder of ['sections','assets','templates','snippets','layout']) {
    let entries; try {entries = await fs.readdir(path.join(root,folder), {withFileTypes:true});} catch(e) {if(e.code==='ENOENT') continue; throw e;}
    for (const e of entries) if(e.isFile()) files[folder+'/'+e.name] = await fs.readFile(path.join(root,folder,e.name),'utf8');
  }
  const errors = [], schemas = {};
  for (const [name,content] of Object.entries(files)) {
    if (/__[A-Z][A-Z0-9_]*__/.test(content)) errors.push(name + ': unresolved build placeholder');
    if (name.startsWith('sections/') && name.endsWith('.liquid')) {
      const m=content.match(/{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/);
      if(m) try {const schema=JSON.parse(m[1]);schemas[name.slice(9,-7)]=schema;errors.push(...validateSettings(schema.settings,name));for(const b of schema.blocks??[])errors.push(...validateSettings(b.settings,name+':'+b.type));} catch {errors.push(name+': invalid schema JSON');}
    }
  }
  for (const [name,content] of Object.entries(files)) if(name.startsWith('templates/')&&name.endsWith('.json')) {
    try {const t=parseThemeJson(content);for(const [id,s] of Object.entries(t.sections??{})) {const schema=schemas[s.type];if(!schema) continue;for(const def of schema.settings??[])if(def.type==='select'&&s.settings?.[def.id]!==undefined&&!String(s.settings[def.id]).includes('{{')&&!(def.options??[]).some(o=>o.value===s.settings[def.id]))errors.push(name+': invalid select value '+id+'.'+def.id);}} catch {errors.push(name+': invalid template JSON');}
  }
  return {passed:errors.length===0,files:Object.keys(files).length,errors,scope:'Partial local schema/placeholder check; does not replace Shopify validation or visual and delivery checks'};
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if(process.argv.length!==3) {console.error('Usage: node theme-files.mjs <theme-output-directory>');process.exitCode=2;}
  else {try {const report=await preflight(path.resolve(process.argv[2]));console.log(JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1;} catch {console.error('PREFLIGHT_FAILED_TO_READ_FILES');process.exitCode=1;}}
}

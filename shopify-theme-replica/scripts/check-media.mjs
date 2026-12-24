import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseThemeJson} from './theme-files.mjs';

// Local contract/evidence validation only. Does not open a browser or certify a capture.
export async function validateMedia(contract, baseDir, stage = 'delivery') {
  const issues = [], seen = new Set();
  const add = (id, message) => issues.push(`media:${id}: ${message}`);
  const resolve = file => {
    if (typeof file !== 'string' || !file || path.isAbsolute(file) || /^[A-Za-z]:[\\/]/.test(file)) throw Error('relative path required');
    const absolute = path.resolve(baseDir,file), relative=path.relative(baseDir,absolute);
    if(relative.startsWith('..'+path.sep)||relative==='..')throw Error('evidence must stay in task directory');
    return absolute;
  };
  const evidence = async (id, files) => {
    if(!Array.isArray(files)||!files.length){add(id,'missing source/approval evidence');return;}
    for(const file of files)try{if(!(await fs.stat(resolve(file))).size)add(id,'empty evidence: '+file);}catch{add(id,'missing or invalid evidence: '+file);}
  };
  if(!['capture','predeploy','delivery'].includes(stage))return ['media: unknown stage'];
  if(contract?.version!==1||contract?.inventoryReviewed!==true||!Array.isArray(contract?.slots))return ['media: version 1, inventoryReviewed:true and slots array required'];
  await evidence('inventory',contract.inventoryEvidence);
  let observations;
  if(stage==='delivery'&&contract.slots.some(s=>s.source?.animated)){
    try{observations=JSON.parse(await fs.readFile(resolve(contract.observationsFile),'utf8'));if(!Array.isArray(observations.results))throw Error();}
    catch{add('observations','actual rendered runtime measurements file required');}
  }
  for(const slot of contract.slots){
    const id=slot.id||'(missing)';if(!slot.id||seen.has(slot.id))add(id,'missing/duplicate slot ID');seen.add(slot.id);
    const source=slot.source||{},target=slot.target||{};
    if(typeof source.animated!=='boolean'||!source.kind||!source.trigger)add(id,'source kind, animated flag and trigger required');
    await evidence(id,source.evidence);
    if(!source.animated)continue;
    if(!Array.isArray(slot.viewport)||slot.viewport.length!==2||slot.viewport.some(n=>!Number.isFinite(n)||n<=0))add(id,'explicit breakpoint viewport required');
    if(!target.kind)add(id,'target media kind required');
    if(target.kind!==source.kind){if(slot.substitution?.approved!==true)add(id,'unapproved change of media kind');else await evidence(id,slot.substitution.evidence);}
    if(stage==='capture')continue;
    const binding=target.binding;
    if(!binding)add(id,'missing target binding/implementation');
    else if(binding.template){
      try{
        const template=parseThemeJson(await fs.readFile(resolve(binding.template),'utf8'));
        const section=template.sections?.[binding.section];
        const settings=binding.block?section?.blocks?.[binding.block]?.settings:section?.settings;
        const value=settings?.[binding.setting];
        if(typeof value!=='string'||!value.trim())add(id,'template media setting is absent/blank: '+binding.setting);
        if(binding.expression&&value!==binding.expression)add(id,'template points to a different media source');
        const liquid=await fs.readFile(resolve(binding.schema),'utf8');
        const schema=JSON.parse(liquid.match(/{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/)?.[1]||'null');
        const definitions=binding.block?schema?.blocks?.find(b=>b.type===section.blocks[binding.block].type)?.settings:schema?.settings;
        const definition=definitions?.find(s=>s.id===binding.setting);
        if(!definition)add(id,'setting not declared in section/block schema');
        if(target.kind==='video'&&definition?.type!=='video'&&!(definition?.type==='url'&&binding.externalVideo===true))add(id,'video is wired to a non-video setting');
      }catch{add(id,'cannot resolve template or schema binding');}
    }else{
      if(!Array.isArray(binding.implementationFiles)||!binding.implementationFiles.length)add(id,'explicit component implementation files required');
      else await evidence(id,binding.implementationFiles);
    }
    if(stage!=='delivery')continue;
    const row=observations?.results?.find(r=>r.id===slot.id&&JSON.stringify(r.viewport)===JSON.stringify(slot.viewport));
    if(!row||!Array.isArray(row.samples)||row.samples.length<2){add(id,'two actual rendered runtime samples at this breakpoint required');continue;}
    const [first,last]=[row.samples[0],row.samples.at(-1)];
    if(!first.visible||!last.visible)add(id,'intended media is not visible');
    if(target.kind==='video'){
      if(row.samples.some(s=>s.tag!=='VIDEO'||!s.src||s.readyState<2||!(s.videoWidth>0)))add(id,'rendered video missing or not decoded (poster does not count)');
      if(!Number.isFinite(first.time)||!Number.isFinite(last.time)||Math.abs(last.time-first.time)<0.01)add(id,'video playback time did not advance');
      if(source.trigger==='autoplay'&&row.samples.some(s=>s.paused||s.autoplay!==true))add(id,'autoplay contract not met');
      for(const flag of ['muted','loop','controls'])if(typeof source[flag]==='boolean'&&row.samples.some(s=>s[flag]!==source[flag]))add(id,flag+' differs from source contract');
    }else if(target.kind==='image'){
      if(row.samples.some(s=>!s.src||s.loaded!==true))add(id,'approved still-image replacement is not loaded');
    }else{
      if(!first.state||!last.state||JSON.stringify(first.state)===JSON.stringify(last.state))add(id,'animation state did not change; a screenshot/asset URL is insufficient');
      if(row.samples.some(s=>s.kind!==target.kind))add(id,'rendered component kind differs from contract');
    }
  }
  return issues;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  try{const file=path.resolve(process.argv[2]),i=process.argv.indexOf('--stage'),stage=i<0?'delivery':process.argv[i+1];const issues=await validateMedia(JSON.parse(await fs.readFile(file,'utf8')),path.dirname(file),stage);if(issues.length){console.error(issues.join('\n'));process.exitCode=1}else console.log('Media contract and local evidence consistency passed; actual capture still requires review.');}
  catch{console.error('Unable to read media contract.');process.exitCode=1;}
}

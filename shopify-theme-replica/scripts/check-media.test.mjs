import test from'node:test';import assert from'node:assert/strict';import fs from'node:fs/promises';import os from'node:os';import path from'node:path';import{validateMedia}from'./check-media.mjs';
test('rejects missing video bindings and still substitutions; validates actual playback evidence',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'shopify-media-check-'));
 try{
  const schema={settings:[{id:'video',type:'video'}]};await fs.writeFile(path.join(root,'section.liquid'),'{% schema %}'+JSON.stringify(schema)+'{% endschema %}');await fs.writeFile(path.join(root,'source.json'),JSON.stringify({kind:'video',visible:true}));
  const config={sections:{feature:{type:'feature',settings:{image:'poster.jpg'}}}},write=()=>fs.writeFile(path.join(root,'template.json'),JSON.stringify(config));await write();
  const slot={id:'desktop',viewport:[1440,900],source:{kind:'video',animated:true,trigger:'autoplay',muted:true,loop:true,controls:false,evidence:['source.json']},target:{kind:'video',binding:{template:'template.json',section:'feature',setting:'video',schema:'section.liquid',expression:'{{ product.metafields.detail.video.value }}'}}};
  const contract={version:1,inventoryReviewed:true,inventoryEvidence:['source.json'],observationsFile:'runtime.json',slots:[slot]};
  assert.deepEqual(await validateMedia(contract,root,'capture'),[]);
  assert((await validateMedia(contract,root,'predeploy')).some(x=>x.includes('absent/blank')));
  config.sections.feature.settings.video=slot.target.binding.expression;await write();assert.deepEqual(await validateMedia(contract,root,'predeploy'),[]);
  const sample={tag:'VIDEO',src:'https://example.test/video.mp4',readyState:4,videoWidth:1280,visible:true,time:1,paused:false,autoplay:true,muted:true,loop:true,controls:false};
  const row={id:'desktop',viewport:[1440,900],samples:[{...sample},{...sample,time:1.6}]},runtime={results:[row]},save=()=>fs.writeFile(path.join(root,'runtime.json'),JSON.stringify(runtime));await save();assert.deepEqual(await validateMedia(contract,root),[]);
  row.samples[1].time=1;await save();assert((await validateMedia(contract,root)).some(x=>x.includes('did not advance')));row.samples[1].time=1.6;
  row.samples[0].tag='IMG';await save();assert((await validateMedia(contract,root)).some(x=>x.includes('video missing')));row.samples[0].tag='VIDEO';
  row.viewport=[390,900];await save();assert((await validateMedia(contract,root)).some(x=>x.includes('breakpoint')));row.viewport=[1440,900];
  row.samples[0].paused=true;await save();assert((await validateMedia(contract,root)).some(x=>x.includes('autoplay')));
  slot.target.kind='image';assert((await validateMedia(contract,root,'capture')).some(x=>x.includes('unapproved')));
  await fs.writeFile(path.join(root,'decision.md'),'User explicitly approved a static image in this slot.');slot.substitution={approved:true,evidence:['decision.md']};assert.deepEqual(await validateMedia(contract,root,'capture'),[]);
  assert((await validateMedia({...contract,inventoryReviewed:false},root,'capture')).length);
 }finally{const resolved=path.resolve(root),parent=path.resolve(os.tmpdir());assert.equal(path.dirname(resolved),parent);assert(path.basename(resolved).startsWith('shopify-media-check-'));await fs.rm(resolved,{recursive:true,force:true});}
});

'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const v=require('./viagem');
const exemplo=require('./exemplo/viagem_iceberg.json');
const clone=o=>JSON.parse(JSON.stringify(o));
const w=(txt,t0=0,dt=0.4)=>txt.split(/\s+/).map((x,i)=>({w:x,s:+(t0+i*dt).toFixed(2),e:+(t0+i*dt+0.3).toFixed(2)}));

test('example viagem is valid and keeps the safety locks',()=>{
 const r=v.validateViagem(exemplo);
 assert.equal(r.ok,true,r.errors.join('; '));
 assert.equal(exemplo.publishingEnabled,false);assert.equal(exemplo.paidGenerationEnabled,false);
});

test('skeleton starts locked and with the default character',()=>{
 const d=v.createViagem({titulo:'Laser na cicatrização'});
 assert.equal(d.formato,'viagem');assert.equal(d.paidGenerationEnabled,false);assert.equal(d.publishingEnabled,false);
 assert.match(d.personagem.descricao,/lab coat/);assert.equal(d.slug,'laser-na-cicatrizacao');
 assert.throws(()=>v.createViagem({}),/titulo is required/);
});

test('paid generation and publishing cannot be switched on in the roteiro',()=>{
 const d=clone(exemplo);d.paidGenerationEnabled=true;d.publishingEnabled=true;
 const errs=v.validateViagem(d).errors.join();
 assert.match(errs,/paidGenerationEnabled/);assert.match(errs,/publishingEnabled/);
});

test('claims need a PMID in references or an official source',()=>{
 const d=clone(exemplo);
 d.cenas[3].claims=[{text:'x',pmids:['999']}];
 assert.match(v.validateViagem(d).errors.join(),/without traceable source/);
 d.cenas[3].claims=[{text:'x',fonte_oficial:{titulo:'Ministério da Saúde'}}];
 assert.equal(v.validateViagem(d).ok,true);
});

test('acronyms in the narration are flagged; long talking scenes too',()=>{
 const d=clone(exemplo);
 d.cenas[5].narracao='A EENM age de forma mecânica.';
 d.cenas[0].narracao='palavra '.repeat(30);
 const r=v.validateViagem(d);
 assert.ok(r.warnings.some(x=>/sigla "EENM"/.test(x)));
 assert.ok(r.warnings.some(x=>/F1: fala de/.test(x)));
 assert.deepEqual(v.siglas('mais ATP na UTI com LASER'),[]);
});

test('tomadas need a real prompt and a supported duration',()=>{
 const d=clone(exemplo);d.cenas[1].prompt='curto';d.cenas[1].duracao=40;
 const errs=v.validateViagem(d).errors.join();
 assert.match(errs,/descriptive prompt/);assert.match(errs,/duracao/);
});

test('prompts carry the character, one-person rule and master style',()=>{
 const p=v.buildPrompts(exemplo);
 assert.equal(p.tomadas.length,9);
 for(const t of p.tomadas){
  assert.match(t.prompt,/@Image1 and @Image2/);assert.match(t.prompt,/Only one person in the scene\./);
  assert.ok(t.prompt.endsWith(v.ESTILO_MESTRE));assert.equal(t.aspect_ratio,'9:16');
 }
 assert.match(p.narracao,/dois mil e vinte e um/);           // narracao_tts wins for the voice
 assert.ok(p.creditos_tomadas>50000&&p.creditos_tomadas<70000);
 assert.ok(v.estimateCredits(exemplo,{resolucao:'1080p'})>p.creditos_tomadas);
 assert.match(v.promptsMarkdown(exemplo,p),/somente depois de aprovar o custo/);
});

test('planScenes anchors scenes and overlays in the narration',()=>{
 const d={cenas:[
  {id:'A',tipo:'fala',narracao:'Vem comigo agora.',overlays:[{tipo:'titulo',texto:'X',gatilho:'agora'}]},
  {id:'B',tipo:'tomada',narracao:'Até 26 por cento menos.',overlays:[{tipo:'contador',valor:26,gatilho:'26'}]},
  {id:'C',tipo:'tomada',narracao:'Terceiro: contrai, relaxa.',overlays:[{tipo:'pill',texto:'y',gatilho:'relaxa'},{tipo:'pill',texto:'z',gatilho:'ausente'}]}]};
 // the transcription merges "26 por cento" into "26 %": scene C must still be found
 const words=[...w('Vem comigo agora.',0),...w('Até 26 % menos.',2),...w('Terceiro, contrai, relaxa.',4)];
 const p=v.planScenes(d,words);
 assert.deepEqual(p.cenas.map(c=>c.t0),[0,2,4]);
 assert.equal(p.cenas[0].t1,2);
 assert.equal(p.cenas[0].overlays[0].t,0.8);
 assert.equal(p.cenas[1].overlays[0].t,2.4);
 assert.equal(p.cenas[2].overlays[0].t,4.8);
 assert.deepEqual(p.naoEncontrados,[{cena:'C',palavra:'ausente'}]);
});

test('render gate refuses scenes without human review',()=>{
 assert.throws(()=>v.assertRenderableViagem(exemplo),/pending human review/);
 const d=clone(exemplo);d.cenas.forEach(c=>{c.revisado=true;});
 assert.equal(v.assertRenderableViagem(d).ok,true);
});

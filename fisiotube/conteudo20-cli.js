#!/usr/bin/env node
'use strict';
// Conteúdo 2.0 — comandos manuais e locais. Nada é publicado; nenhuma API paga é chamada.
//   storyboard "<tema>" [--query "<busca PubMed>"] [--desde 2015] [--ate 2026] [--tipos ecr,revisao_sistematica] [--formato reel|vsl] [--marca X] [--out storyboard.json]
//   conferir <roteiro.json> [--out conferencia.md]   folha para checar cada card de prova contra o resumo do estudo
//   referencias <roteiro.json|storyboard.json>   preenche references (título, DOI, ano, revista, desenho) pelos PMIDs citados
//   validate <storyboard.json>
//   transcribe <video.mp4> [words.json]
//   corrigir <storyboard.json> <words.json>   junta palavras quebradas e aplica correcoes_transcricao (guarda words_bruto.json)
//   sync <storyboard.json> <words.json> --inicio 5 [--fim 61.3] [--arquivo src.mp4] [--cx 960] [--sem-camera 8.6-19.2,52.8-56.3] [--out cenas.json]
//   render <pasta>   (exige cenas.json, storyboard.json revisado e o vídeo-fonte na pasta)
//   validate-v2 <roteiro.json>          formato v2 (6 tipos de tela alternados)
//   render-v2 <pasta> [roteiro.json] [--sem-html]   exige roteiro revisado + os vídeos citados em clip
//   cards <pasta> [roteiro.json]         só gera os cards em HTML (prova, dados) em <pasta>/_cards para conferir o visual
//   validate-viagem <viagem.json>        formato Miniatura Rodrigo (apresentador miniaturizado dentro do corpo)
//   prompts-viagem <viagem.json> [--resolucao 720p|1080p] [--out prompts.md]   prompts das tomadas + narração + créditos estimados
//   sync-viagem <viagem.json> <words.json> [--out plano.json]   início de cada cena e de cada rótulo na narração
//   render-viagem <pasta> [viagem.json] [--previa 3,11,30]   exige roteiro revisado (prévias de quadros, não)
const fs=require('fs');
const path=require('path');
const {spawnSync}=require('child_process');
const {createStoryboard,validateStoryboard,assertRenderable}=require('./conteudo20/storyboard');
const {buildCenas}=require('./conteudo20/sync');
const {validateRoteiro,assertRenderableV2}=require('./conteudo20/roteiro_v2');
const {enrichReferences}=require('./conteudo20/referencias');
const {nivelReferencia}=require('./evidencia');
const {conferir}=require('./conteudo20/conferencia');
const {corrigirTranscricao}=require('./conteudo20/transcricao');
const {renderCards,cenasHtml}=require('./conteudo20/cards/render-cards');
const viagem=require('./conteudo20/viagem');

const RENDER_DIR=path.join(__dirname,'conteudo20','render');
const readJson=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const writeJson=(f,o)=>fs.writeFileSync(f,JSON.stringify(o,null,1)+'\n');

function parse(argv){
 const pos=[],opt={};
 for(let i=0;i<argv.length;i++){
  if(argv[i].startsWith('--')) opt[argv[i].slice(2)]=argv[i+1]!==undefined&&!argv[i+1].startsWith('--')?argv[++i]:true;
  else pos.push(argv[i]);
 }
 return {pos,opt};
}

function python(script,args,cwd){
 const bin=process.env.PYTHON||(process.platform==='win32'?'python':'python3');
 const r=spawnSync(bin,[path.join(RENDER_DIR,script),...args],{cwd,stdio:'inherit'});
 if(r.error) throw r.error;
 if(r.status!==0) throw new Error(`${script} exited with ${r.status}`);
}

async function main(argv=process.argv.slice(2)){
 const [cmd,...rest]=argv;const {pos,opt}=parse(rest);
 if(cmd==='storyboard'){
  const topic=pos.join(' ').trim();
  if(!topic) throw new Error('Usage: storyboard "<tema>" [--query "..."]');
  let draft={references:[]};
  if(opt.query!==undefined||opt.pubmed||opt.desde||opt.tipos){
   const {prepareScientificStrategy}=require('./strategy-adapter');
   ({draft}=await prepareScientificStrategy({topic,query:typeof opt.query==='string'?opt.query:topic,maxResults:5,
    desde:typeof opt.desde==='string'?opt.desde:undefined,ate:typeof opt.ate==='string'?opt.ate:undefined,
    tipos:typeof opt.tipos==='string'?opt.tipos.split(',').map(t=>t.trim()).filter(Boolean):[]}));
  }
  const sb=createStoryboard({topic,draft,formato:opt.formato||'reel',marca:opt.marca||'FisioTube'});
  const out=opt.out||`${sb.slug}.storyboard.json`;
  writeJson(out,sb);
  console.log(`Storyboard skeleton -> ${out} (${sb.references.length} referências). Preencha cenas e revise.`);
 }else if(cmd==='corrigir'){
  if(pos.length<2) throw new Error('Usage: corrigir <storyboard.json> <words.json>');
  const bruto=path.join(path.dirname(path.resolve(pos[1])),'words_bruto.json');
  if(!fs.existsSync(bruto)) fs.copyFileSync(pos[1],bruto);
  const {words,aplicadas}=corrigirTranscricao(readJson(bruto),readJson(pos[0]).correcoes_transcricao);
  writeJson(pos[1],words);
  console.log(`${aplicadas.length} correção(ões) -> ${pos[1]} (original em words_bruto.json)`);
  for(const a of aplicadas) console.log(`  ${a.s}s: "${a.de}" -> "${a.para}"`);
 }else if(cmd==='cards'){
  const dir=path.resolve(pos[0]||'.');const file=pos[1]||'roteiro.json';
  const v=validateRoteiro(readJson(path.join(dir,file)));
  if(!v.ok) throw new Error('Roteiro inválido:\n- '+v.errors.join('\n- '));
  const r=await renderCards(dir,file);
  console.log(`${r.cenas} cena(s), ${r.quadros} quadro(s) novos em ${path.join(dir,'_cards')}. O último PNG de cada pasta é o card completo.`);
 }else if(cmd==='conferir'){
  if(!pos[0]) throw new Error('Usage: conferir <roteiro.json> [--out conferencia.md]');
  const out=typeof opt.out==='string'?opt.out:'conferencia.md';
  fs.writeFileSync(out,await conferir(readJson(pos[0])));
  console.log(`Folha de conferência -> ${out}. Revise cada card antes de marcar revisado: true.`);
 }else if(cmd==='referencias'){
  if(!pos[0]) throw new Error('Usage: referencias <roteiro.json|storyboard.json>');
  const {doc,naoEncontrados,fracos}=await enrichReferences(readJson(pos[0]));
  writeJson(pos[0],doc);
  console.log(`${doc.references.length} referências atualizadas em ${pos[0]}.`);
  for(const r of doc.references) console.log(`  PMID ${r.pmid}: nível ${nivelReferencia(r)||'?'} (${r.design||'?'}${r.year?', '+r.year:''}) — ${r.title||'(sem título)'}`);
  if(fracos.length) console.warn('Atenção: desenho de evidência fraco (relato de caso, revisão narrativa ou outro): PMID '+fracos.join(', '));
  if(naoEncontrados.length){console.warn('PMIDs não encontrados no PubMed: '+naoEncontrados.join(', '));process.exitCode=3;}
 }else if(cmd==='validate'){
  const v=validateStoryboard(readJson(pos[0]));
  console.log(JSON.stringify(v,null,2));
  if(!v.ok) process.exitCode=1;
 }else if(cmd==='transcribe'){
  if(!pos[0]) throw new Error('Usage: transcribe <video.mp4> [words.json]');
  python('transcribe.py',[path.resolve(pos[0]),path.resolve(pos[1]||'words.json')],process.cwd());
 }else if(cmd==='sync'){
  if(pos.length<2) throw new Error('Usage: sync <storyboard.json> <words.json> --inicio <s>');
  const sb=readJson(pos[0]);
  const {words:corrigidas}=corrigirTranscricao(readJson(pos[1]),sb.correcoes_transcricao);
  const {cenas,naoEncontrados}=buildCenas(sb,corrigidas,{
   arquivo:opt.arquivo||'src.mp4',inicio:Number(opt.inicio||0),fim:opt.fim!==undefined?Number(opt.fim):undefined,cx:Number(opt.cx||960),
   cameraIndisponivel:typeof opt['sem-camera']==='string'?opt['sem-camera'].split(',').map(r=>r.split('-').map(Number)):[]});
  writeJson(opt.out||'cenas.json',cenas);
  console.log(`cenas.json -> ${opt.out||'cenas.json'}`);
  if(naoEncontrados.length){console.warn('Gatilhos não encontrados na fala (ajuste o storyboard):');for(const x of naoEncontrados) console.warn(`  ${x.cena}: "${x.palavra}"`);process.exitCode=3;}
 }else if(cmd==='render'){
  const dir=path.resolve(pos[0]||'.');
  assertRenderable(readJson(path.join(dir,'storyboard.json')));
  python('render.py',[],dir);
  console.log('Vídeo gerado como RASCUNHO. Revisão humana obrigatória antes de qualquer publicação.');
 }else if(cmd==='validate-v2'){
  const v=validateRoteiro(readJson(pos[0]));
  console.log(JSON.stringify(v,null,2));
  if(!v.ok) process.exitCode=1;
 }else if(cmd==='render-v2'){
  const dir=path.resolve(pos[0]||'.');const file=pos[1]||'roteiro.json';
  const rt=readJson(path.join(dir,file));
  assertRenderableV2(rt);
  const missing=rt.cenas.filter(c=>c.clip).map(c=>c.clip[0]).filter(f=>!fs.existsSync(path.join(dir,f)));
  if(missing.length) throw new Error('Vídeos não encontrados na pasta: '+[...new Set(missing)].join(', '));
  if(opt['sem-html']){
   if(rt.cenas.some(c=>c.tipo==='dados')) throw new Error('cenas do tipo dados precisam dos cards em HTML; tire --sem-html');
   process.env.CONTEUDO20_SEM_HTML='1';
  }else if(cenasHtml(rt).length){
   console.log('Cards em HTML:');
   try{await renderCards(dir,file);}
   catch(err){
    if(rt.cenas.some(c=>c.tipo==='dados')) throw new Error('Cards em HTML falharam ('+err.message.split('\n')[0]+'). Instale o navegador com: npx playwright install chromium');
    console.warn('Cards em HTML indisponíveis ('+err.message.split('\n')[0]+'); usando o desenho antigo.');
    process.env.CONTEUDO20_SEM_HTML='1';
   }
  }
  python('render_v2.py',[file],dir);
  console.log('Vídeo gerado como RASCUNHO. Revisão humana obrigatória antes de qualquer publicação.');
 }else if(cmd==='validate-viagem'){
  const v=viagem.validateViagem(readJson(pos[0]));
  console.log(JSON.stringify(v,null,2));
  if(!v.ok) process.exitCode=1;
 }else if(cmd==='prompts-viagem'){
  if(!pos[0]) throw new Error('Usage: prompts-viagem <viagem.json> [--resolucao 720p|1080p] [--out prompts.md]');
  const doc=readJson(pos[0]);const v=viagem.validateViagem(doc);
  if(!v.ok) throw new Error('Roteiro inválido:\n- '+v.errors.join('\n- '));
  const plan=viagem.buildPrompts(doc,{resolucao:typeof opt.resolucao==='string'?opt.resolucao:'720p'});
  const out=typeof opt.out==='string'?opt.out:'prompts.md';
  fs.writeFileSync(out,viagem.promptsMarkdown(doc,plan));
  writeJson(out.replace(/\.md$/,'')+'.json',plan);
  console.log(`Prompts -> ${out} (${plan.tomadas.length} tomadas, ≈ ${plan.creditos_tomadas} créditos; narração ≈ ${plan.creditos_tts}).`);
  console.log('Nada foi gerado: aprove o custo e gere fora do código.');
  for(const w of v.warnings) console.warn('Aviso: '+w);
 }else if(cmd==='sync-viagem'){
  if(pos.length<2) throw new Error('Usage: sync-viagem <viagem.json> <words.json> [--out plano.json]');
  const doc=readJson(pos[0]);
  const {words}=corrigirTranscricao(readJson(pos[1]),doc.correcoes_transcricao);
  const plano=viagem.planScenes(doc,words);
  const out=typeof opt.out==='string'?opt.out:'plano.json';
  writeJson(out,plano);
  console.log(`plano.json -> ${out} (${plano.cenas.length} cenas, ${plano.duracao.toFixed(1)} s)`);
  if(plano.naoEncontrados.length){console.warn('Não encontrados na narração (ajuste o roteiro):');for(const x of plano.naoEncontrados) console.warn(`  ${x.cena}: "${x.palavra}"`);process.exitCode=3;}
 }else if(cmd==='render-viagem'){
  const dir=path.resolve(pos[0]||'.');const file=pos[1]||'viagem.json';
  const doc=readJson(path.join(dir,file));
  for(const f of ['plano.json','words.json',doc.narracao?.arquivo||'narracao.mp3']) if(!fs.existsSync(path.join(dir,f))) throw new Error(`Falta ${f} na pasta`);
  if(typeof opt.previa==='string'){
   python('render_viagem.py',[file,'--previa',...opt.previa.split(',')],dir);
   return;
  }
  viagem.assertRenderableViagem(doc);
  python('render_viagem.py',[file],dir);
  console.log('Vídeo gerado como RASCUNHO. Revisão humana obrigatória antes de qualquer publicação.');
 }else{
  console.error('Commands: storyboard | referencias | conferir | corrigir | cards | validate | transcribe | sync | render | validate-v2 | render-v2 | validate-viagem | prompts-viagem | sync-viagem | render-viagem');process.exitCode=2;
 }
}

if(require.main===module)main().catch(err=>{console.error('Conteúdo 2.0 failed:',err.message);process.exitCode=1;});
module.exports={main,parse};

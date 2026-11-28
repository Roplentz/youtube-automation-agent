'use strict';
// Formato "Miniatura Rodrigo": o apresentador encolhe e mostra por dentro do corpo como um mecanismo
// clínico acontece. Fora do corpo ele fala para a câmera (gravação real ou clone); dentro do corpo
// ele só anda, aponta e reage, com a narração em off — sem lipsync para errar.
//
// Este módulo é puro e local: valida o roteiro, monta os prompts das tomadas de IA e a narração,
// estima créditos e sincroniza cenas e rótulos com a transcrição. Ele NÃO chama APIs pagas
// (Kling, ElevenLabs etc.): os prompts saem em arquivo para geração manual ou por um agente com
// aprovação de custo, e o render só roda depois da revisão humana de cada cena.
const {assessClaims}=require('../scientific-core');

const TIPOS=new Set(['fala','tomada']);
const OVERLAYS=new Set(['titulo','pill','contador','selo','cards']);
const CORES=new Set(['laranja','branco','verde','vermelho']);
const MODELOS_VIDEO=new Set(['kling-4','kling-3-pro','veo-3.1-generate-001','bytedance-seedance-v2.5']);
const MODELOS_FALA=new Set(['gravacao','bytedance-omnihuman-v1.5','creatify-aurora']);
const WORDS_PER_SECOND=2.3;

const ESTILO_MESTRE='Vertical 9:16 cinematic 3D medical animation, scientifically plausible anatomy, photoreal tissue with subsurface scattering, volumetric light, shallow depth of field. Educational and clean, not gory, no blood. Absolutely no text, letters, numbers, labels, logos or watermarks. No morphing clothes, no distorted hands, stable facial features.';
const UMA_PESSOA='Only one person in the scene.';
const PERSONAGEM_PADRAO={
 descricao:'short salt-and-pepper hair, trimmed grey beard, open white lab coat over a black button-up shirt, dark grey trousers, black sneakers',
 retrato:'ref/rodrigo_retrato.jpg',corpo_inteiro:'ref/rodrigo_corpo_inteiro.jpg'
};

// Custos observados no ElevenLabs em 27/11/2026 (créditos por segundo de vídeo). Só para orientar a
// aprovação do gasto: o valor real vem do estimate_only da plataforma antes de cada lote.
const CREDITOS_POR_SEGUNDO={'kling-4':{'720p':951,'1080p':1427}};
const CREDITOS_POR_PALAVRA_TTS=5.8;

const norm=w=>String(w).normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9%]+/g,'');
const palavras=t=>String(t||'').trim().split(/\s+/).filter(Boolean);

function createViagem({titulo,slug,personagem={}}={}){
 if(typeof titulo!=='string'||!titulo.trim()) throw new Error('titulo is required');
 return {
  formato:'viagem',titulo:titulo.trim(),slug:slug||require('./storyboard').slugify(titulo),
  status:'DRAFT_REVIEW_REQUIRED',scientificReviewRequired:true,publishingEnabled:false,paidGenerationEnabled:false,
  duracao_alvo:80,personagem:{...PERSONAGEM_PADRAO,...personagem},
  narracao:{arquivo:'narracao.mp3',voz:'clone do apresentador'},
  cenas:[],cta:{texto:'Comente PALAVRA',palavra:''},destaques:[],references:[],legenda_post:''
 };
}

// Siglas na fala soam mal na voz clonada e o apresentador prefere o termo por extenso.
function siglas(texto){return palavras(texto).map(w=>w.replace(/[^\p{L}-]/gu,'')).filter(w=>/^\p{Lu}{3,}$/u.test(w)&&!['UTI','ATP','LASER'].includes(w));}

function validateViagem(doc){
 const errors=[],warnings=[];
 if(!doc||typeof doc!=='object') return {ok:false,errors:['roteiro must be an object'],warnings};
 if(doc.formato!=='viagem') errors.push('formato must be viagem');
 if(doc.publishingEnabled!==false) errors.push('publishingEnabled must be false');
 if(doc.paidGenerationEnabled!==false) errors.push('paidGenerationEnabled must be false (generation is approved per batch, outside the code)');
 if(doc.scientificReviewRequired!==true) errors.push('scientificReviewRequired must be true');
 if(!doc.personagem?.descricao) errors.push('personagem.descricao is required (same text in every prompt)');
 if(!Array.isArray(doc.cenas)||!doc.cenas.length) errors.push('cenas must be a non-empty array');
 const ids=new Set();let falaSeg=0;
 for(const c of doc.cenas||[]){
  const id=c.id||'?';
  if(ids.has(id)) errors.push(`${id}: duplicated id`); ids.add(id);
  if(!TIPOS.has(c.tipo)) errors.push(`${id}: tipo must be fala or tomada`);
  if(!palavras(c.narracao).length) errors.push(`${id}: narracao is required (it anchors the scene in the transcription)`);
  for(const s of siglas(c.narracao)) warnings.push(`${id}: sigla "${s}" na narração — prefira o termo por extenso`);
  if(c.tipo==='tomada'){
   if(!c.prompt||palavras(c.prompt).length<15) errors.push(`${id}: tomada needs a descriptive prompt (15+ words)`);
   if(c.modelo&&!MODELOS_VIDEO.has(c.modelo)) errors.push(`${id}: unknown video modelo ${c.modelo}`);
   if(!(c.duracao>=3&&c.duracao<=15)) errors.push(`${id}: duracao must be between 3 and 15 s`);
   if(c.personagem!==false&&/\b(speak|speaks|speaking|talk|talks|talking|lip-?sync)\b/i.test(c.prompt||'')) warnings.push(`${id}: dentro do corpo o apresentador não fala para a câmera (sem lipsync)`);
  }
  if(c.tipo==='fala'){
   if(c.modelo&&!MODELOS_FALA.has(c.modelo)) errors.push(`${id}: fala modelo must be gravacao, bytedance-omnihuman-v1.5 or creatify-aurora`);
   const s=palavras(c.narracao).length/WORDS_PER_SECOND;falaSeg+=s;
   if(s>8) warnings.push(`${id}: fala de ~${s.toFixed(1)} s — acima de 8 s a sincronia piora; divida em duas cenas`);
  }
  for(const o of c.overlays||[]){
   if(!OVERLAYS.has(o.tipo)) errors.push(`${id}: unknown overlay ${o.tipo}`);
   if(o.cor&&!CORES.has(o.cor)) errors.push(`${id}: unknown cor ${o.cor}`);
   if(o.tipo==='contador'&&!Number.isFinite(o.valor)) errors.push(`${id}: contador needs a numeric valor`);
   if(o.tipo==='cards'&&!(o.itens||[]).length) errors.push(`${id}: cards needs itens`);
  }
  const ext=(c.claims||[]).filter(k=>k.fonte_oficial);
  for(const k of ext) if(!k.fonte_oficial.titulo) errors.push(`${id}: fonte_oficial needs titulo`);
  for(const a of assessClaims((c.claims||[]).filter(k=>!k.fonte_oficial),doc.references||[])){
   if(a.status==='missing_source') errors.push(`${id}: claim without traceable source: "${a.claim}"`);
  }
  if(ext.length) warnings.push(`${id}: fonte fora do PubMed (${ext.map(k=>k.fonte_oficial.titulo).join('; ')}) — confira o documento`);
  if((c.claims||[]).length&&!c.rodape) warnings.push(`${id}: cena com afirmação sem rodape de fonte na tela`);
 }
 if(falaSeg>25) warnings.push(`falas para a câmera somam ~${Math.round(falaSeg)} s — o formato pede 15 a 20 s`);
 const dur=estimateDuration(doc);
 if(doc.duracao_alvo&&Math.abs(dur-doc.duracao_alvo)>doc.duracao_alvo*0.25) warnings.push(`estimated ${dur}s vs target ${doc.duracao_alvo}s`);
 return {ok:!errors.length,errors,warnings,estimatedSeconds:dur};
}

function estimateDuration(doc){return Math.round((doc.cenas||[]).reduce((n,c)=>n+palavras(c.narracao).length,0)/WORDS_PER_SECOND*10)/10;}

function buildPrompt(doc,cena){
 const p=doc.personagem||PERSONAGEM_PADRAO;
 const quem=cena.personagem===false?'':`The presenter is the man from @Image1 and @Image2 (same face, ${p.descricao}), the size of an ant. ${UMA_PESSOA} `;
 return `${quem}${String(cena.prompt).trim()} ${ESTILO_MESTRE}`.replace(/\s+/g,' ').trim();
}

// Tomadas para gerar (prompts prontos) + texto da narração para a voz clonada.
function buildPrompts(doc,{resolucao='720p'}={}){
 const tomadas=(doc.cenas||[]).filter(c=>c.tipo==='tomada').map(c=>({
  id:c.id,modelo:c.modelo||'kling-4',duracao_s:c.duracao,aspect_ratio:'9:16',resolucao,
  referencias:c.personagem===false?[]:[doc.personagem.retrato,doc.personagem.corpo_inteiro],
  prompt:buildPrompt(doc,c),creditos_estimados:estimateCredits({cenas:[c]},{resolucao})
 }));
 const falas=(doc.cenas||[]).filter(c=>c.tipo==='fala').map(c=>({id:c.id,modelo:c.modelo||'gravacao',texto:c.narracao,
  referencia:c.modelo&&c.modelo!=='gravacao'?doc.personagem.retrato:null}));
 const narracao=(doc.cenas||[]).map(c=>c.narracao_tts||c.narracao).join('\n\n');
 return {tomadas,falas,narracao,creditos_tts:Math.round(palavras(narracao).length*CREDITOS_POR_PALAVRA_TTS),
  creditos_tomadas:tomadas.reduce((n,t)=>n+t.creditos_estimados,0)};
}

function estimateCredits(doc,{resolucao='720p'}={}){
 return Math.round((doc.cenas||[]).filter(c=>c.tipo==='tomada').reduce((n,c)=>{
  const tab=CREDITOS_POR_SEGUNDO[c.modelo||'kling-4']||CREDITOS_POR_SEGUNDO['kling-4'];
  return n+(tab[resolucao]||tab['720p'])*c.duracao;
 },0));
}

function promptsMarkdown(doc,plan){
 const l=[`# Miniatura Rodrigo — Prompts — ${doc.titulo}`,'',
  'Gerar manualmente ou por agente, **somente depois de aprovar o custo** (rode estimate_only na plataforma).',
  'Ligue as fotos na porta `reference_images` (não em start_frame/end_frame) e confira que `generate_audio` está desligado.','',
  `Créditos estimados: tomadas ≈ ${plan.creditos_tomadas.toLocaleString('pt-BR')} · narração ≈ ${plan.creditos_tts.toLocaleString('pt-BR')}`,'',
  '## Narração (voz clonada)','','```',plan.narracao,'```',''];
 if(plan.falas.length){
  l.push('## Falas para a câmera','');
  for(const f of plan.falas) l.push(`- **${f.id}** (${f.modelo}): "${f.texto}"`);
  l.push('');
 }
 l.push('## Tomadas','');
 for(const t of plan.tomadas){
  l.push(`### ${t.id} · ${t.modelo} · ${t.duracao_s} s · ${t.resolucao} · ≈ ${t.creditos_estimados.toLocaleString('pt-BR')} créditos`);
  if(t.referencias.length) l.push(`Referências: ${t.referencias.join(', ')}`);
  l.push('','```',t.prompt,'```','');
 }
 return l.join('\n');
}

// Sincronia: cada cena começa na primeira palavra da sua narração; cada overlay entra na palavra-gatilho.
function planScenes(doc,words){
 const W=(words||[]).filter(w=>norm(w.w));
 const out=[],naoEncontrados=[];let i=0;
 for(const c of doc.cenas||[]){
  const toks=palavras(c.narracao).map(norm).filter(Boolean);
  let k=i;
  while(k<W.length&&!(norm(W[k].w)===toks[0]&&(toks.length<2||!W[k+1]||norm(W[k+1].w)===toks[1]))) k++;
  if(k>=W.length){naoEncontrados.push({cena:c.id,palavra:toks.slice(0,2).join(' ')});k=i;}
  out.push({id:c.id,tipo:c.tipo,i0:k,t0:W[k]?W[k].s:0,clip:c.clip||null,modelo:c.modelo||null,rodape:c.rodape||null,etiqueta:c.etiqueta||null,overlays:c.overlays||[]});
  i=Math.min(k+1,W.length);
 }
 for(let j=0;j<out.length;j++){
  const fim=j+1<out.length?out[j+1].t0:(W.length?W[W.length-1].e+0.5:0);
  out[j].t1=Math.max(fim,out[j].t0+0.5);
  const dentro=W.filter(w=>w.s>=out[j].t0-0.05&&w.s<out[j].t1);
  const achar=(p,depois=-1)=>{const tk=palavras(p).map(norm);const x=dentro.find(w=>w.s>depois&&norm(w.w).startsWith(tk[0]));return x?x.s:null;};
  out[j].overlays=out[j].overlays.map(o=>{
   const r={...o};
   if(o.gatilho){r.t=achar(o.gatilho);if(r.t===null){naoEncontrados.push({cena:out[j].id,palavra:o.gatilho});r.t=out[j].t0;}}
   else r.t=out[j].t0+0.1;
   if(o.itens) r.itens=o.itens.map(it=>({...it,t:it.gatilho?(achar(it.gatilho)??r.t):r.t}));
   return r;
  });
  delete out[j].i0;
 }
 return {cenas:out,duracao:out.length?out[out.length-1].t1:0,naoEncontrados};
}

function assertRenderableViagem(doc){
 const v=validateViagem(doc);
 const pending=(doc.cenas||[]).filter(c=>c.revisado!==true).map(c=>c.id);
 if(pending.length) v.errors.push(`scenes pending human review: ${pending.join(', ')}`);
 if(v.errors.length){const e=new Error('Viagem not renderable:\n- '+v.errors.join('\n- '));e.errors=v.errors;throw e;}
 return v;
}

module.exports={createViagem,validateViagem,buildPrompt,buildPrompts,promptsMarkdown,estimateCredits,estimateDuration,planScenes,assertRenderableViagem,siglas,
 ESTILO_MESTRE,UMA_PESSOA,PERSONAGEM_PADRAO,CREDITOS_POR_SEGUNDO};

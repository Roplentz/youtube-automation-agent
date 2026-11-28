---
name: "viagem-miniatura-corpo"
description: "Miniatura Rodrigo cria um Reel educativo em que o Rodrigo, miniaturizado, viaja dentro do corpo explicando um mecanismo clínico: roteiro, personagem, narração e falas com o clone, tomadas de IA e montagem com rótulos e fontes."
---

# Miniatura Rodrigo

Formato: o Rodrigo encolhe, entra no corpo e mostra por dentro o que acontece (como uma lesão nasce, onde um recurso físico age). Vídeo vertical 1080x1920, de 60 a 90 s.
- **Fora do corpo** (abertura, frase de virada e CTA): ele aparece falando, gravado de verdade ou gerado com o clone a partir da foto e da voz clonada.
- **Dentro do corpo:** ele não fala para a câmera. Anda, aponta e reage enquanto a narração entra em off. Sem boca na tela, não há lipsync para errar.

Referência aprovada: Reel "Viagem ao iceberg da lesão por pressão" (estimulação elétrica neuromuscular + laser), de 27/11/2026.

## 1. Roteiro (doc no Claude Docs)
Crie um doc com: conceito, roteiro cena a cena (tabela # · tempo · tipo · narração · imagem · na tela), personagem, prompts por tomada, montagem e checklist.
- 10 a 12 cenas e de 160 a 200 palavras (≈ 2,3 palavras/s).
- Tipos: **F** = fala para a câmera (só abertura, uma frase de virada e o CTA, 15 a 20 s no total); **T** = tomada de IA com narração em off.
- Estrutura: gancho ao lado do leito → encolher → 6 a 8 tomadas internas (problema → mecanismo → intervenção) → frase de virada → saída/crescer → CTA ("Comente PALAVRA").
- Rigor: todo número e mecanismo com fonte conferida no PubMed. A fonte aparece no rodapé da cena. Dado de outra população (ex.: lesão medular) é sinalizado. Mecanismo não vira promessa de resultado.
- Termos por extenso na fala ("estimulação elétrica neuromuscular", não "EENM"). É preferência do Rodrigo.

## 2. Personagem
- Referências: retrato e corpo inteiro com a mesma roupa (jaleco branco aberto, camisa preta, calça cinza-escuro, tênis preto). Se ele mandar uma imagem com as duas, recorte em `rodrigo_retrato.jpg` e `rodrigo_corpo_inteiro.jpg`.
- Descrição fixa em todo prompt: `the man from @Image1 and @Image2 (same face, short salt-and-pepper hair, trimmed grey beard, open white lab coat over a black button-up shirt, dark grey trousers, black sneakers), the size of an ant. Only one person in the scene.`
- Para subir fotos ou áudios no ElevenLabs sem pedir upload: `Higgsfield media_upload` → `curl PUT` dos arquivos → `media_confirm` → use a URL do cloudfront em `ElevenLabs creative_attach_reference_file` com o flow_id.

## 3. Narração
- ElevenLabs, voz clonada **Rodrigo Plentz** (`HFQZQKA0O9KRHuxrYrvK`), modelo `eleven_v4`, `generations_count: 1` para economizar. A narração inclui também as falas F: elas servem de áudio para o clone.
- Números por extenso no texto ("dois mil e vinte e um", "vinte e seis por cento"); siglas que precisem ficar soletradas com hífen (A-T-P).
- Para corrigir uma frase depois, gere só as frases novas e encaixe com `ffmpeg atrim + concat` nos tempos da transcrição. Não refaça a narração inteira.
- Transcrição palavra a palavra com faster-whisper `medium` (passe um array numpy de um WAV 16 kHz mono, não o caminho). Ela define o início de cada cena e os gatilhos dos rótulos.

## 4. Falas para a câmera (cenas F)
Pergunte primeiro se o Rodrigo vai gravar. Gravação real é a melhor opção: vertical, 4K se possível, ao lado de um leito ou no consultório, uma fala por take.

Se não for gravar, gere as falas com o clone:
1. Recorte da narração final o trecho de cada cena F (com `ffmpeg`, usando os tempos da transcrição), com 0,2 s de folga em cada ponta.
2. Suba cada trecho e o retrato no flow (passo 2).
3. Gere um vídeo por fala com um modelo que **anima uma foto falando**: `bytedance-omnihuman-v1.5` (padrão) ou `creatify-aurora`. Ligue a foto e o áudio nas portas certas com `creative_connect_flow_nodes`, conferindo os nomes em `creative_get_model_schema`. Use prompt curto: expressão calma e confiante, leve movimento de cabeça, fundo de UTI ou consultório.
4. **Nunca** use lipsync sobre vídeo antigo (Veed Lipsync): na primeira tentativa, sobre um vídeo 720p com zoom, a boca tremeu e perdeu sincronia.
5. Falas curtas (3 a 6 s cada) sincronizam melhor. Se uma fala passar de 8 s, divida em dois clipes.
6. Confira cada clipe antes de montar: boca em sincronia, rosto estável, nada estranho nas mãos. Clipe ruim é gerado de novo só com aprovação do custo.

## 5. Tomadas de IA (Kling 4 no ElevenLabs)
- Crie um flow, anexe as duas fotos e adicione os nós com `creative_add_flow_node` (video-generation, `kling-4`, `duration_secs`, `aspect_ratio: 9:16`, `resolution`).
- **Não use `connect_from` para as fotos:** ele liga em start_frame/end_frame. Ligue depois com `creative_connect_flow_nodes`, `target_port: reference_images`.
- Confira se o nó não ficou com `generate_audio: true`. Se ficou, refaça `model_parameters` só com os três parâmetros.
- Estilo mestre no fim de cada prompt: `Vertical 9:16 cinematic 3D medical animation, scientifically plausible anatomy, photoreal tissue with subsurface scattering, volumetric light, shallow depth of field. Educational and clean, not gory, no blood. Absolutely no text, letters, numbers, labels, logos or watermarks. No morphing clothes, no distorted hands, stable facial features.`
- `Only one person in the scene.` sempre: sem isso, o Kling às vezes cria um segundo Rodrigo minúsculo.

## 6. Custos e créditos
- Antes de cada lote: `estimate_only`, mostre o valor ao Rodrigo e compare com os créditos restantes. Em 27/11/2026 um lote estourou o limite do plano e uma tomada ficou de fora. O Higgsfield estava no plano gratuito.
- Teste 2 tomadas em **720p** (≈ 6.700 créditos para 7 s; 7.600 para 8 s; 4.750 para 5 s) e aprove rosto e estilo. Gere o resto em 720p para a prévia. Só as tomadas aprovadas vão para 1080p (≈ 50% mais caro).
- Narração de ≈ 180 palavras: ≈ 1.050 créditos; correção de duas frases: ≈ 120.

## 7. Montagem
1. **Base:** para cada cena, ajuste o clipe ao tempo da fala (`setpts` entre 0,7x e 1,6x de velocidade, `tpad stop_mode=clone` para segurar o último quadro, `trim`), escale para 1080x1920, 30 fps, e concatene em `base.mp4`. Clipes de fala do clone entram sem mudar a velocidade. Clipe que ainda faltar = placeholder com etiqueta vermelha ("FALA REAL · você grava" ou "provisória").
2. **Overlay (PIL, quadro a quadro):** números e rótulos entram na palavra em que são ditos; no máximo 2 elementos novos por frase; fonte no rodapé (y ≈ 1420); legenda de até 3 palavras em y ≈ 1560, Poppins Bold branca com contorno preto e termos-chave em laranja #FF7A3D. Nas cenas F, títulos no alto, sem cobrir o rosto.
   - Poppins no container: Bold, Medium e Regular (não existe SemiBold). Ela não tem setas: desenhe com polígono. Use "O2" e não "O₂".
3. Áudio = narração final; `-shortest`, AAC 192k, `+faststart`.
4. Prévia: folha com 12 quadros antes do render completo (≈ 1 min para 80 s).

## 8. Entrega
- Envie o MP4 com SendUserFile e liste o que é provisório.
- Legenda do post: gancho em 1 linha, 2 ou 3 parágrafos curtos, lista numerada do mecanismo, CTA "Comente PALAVRA", linha de referências, "Imagens das cenas internas geradas com IA para fins educativos", hashtags (#fisioterapia + tema + #fisioterapiahospitalar). Se as falas forem do clone, inclua isso na mesma linha de aviso.
- Lembre de deixar pronta a resposta automática para quem comentar a palavra do CTA.

## No repositório (FisioTube IA)

O formato também existe como comandos do `conteudo20-cli.js`, com as mesmas travas do resto do FisioTube (nada é publicado, nenhuma API paga é chamada, render completo só com revisão humana):

```
node fisiotube/conteudo20-cli.js validate-viagem viagem.json
node fisiotube/conteudo20-cli.js prompts-viagem viagem.json --resolucao 720p      # prompts.md + créditos estimados
node fisiotube/conteudo20-cli.js transcribe narracao.mp3 words.json
node fisiotube/conteudo20-cli.js sync-viagem viagem.json words.json              # plano.json
node fisiotube/conteudo20-cli.js render-viagem <pasta> viagem.json --previa 3,17,45
node fisiotube/conteudo20-cli.js render-viagem <pasta> viagem.json               # exige revisado: true em todas as cenas
```

Contrato e exemplo real: `fisiotube/conteudo20/README.md` (seção "Formato Miniatura Rodrigo") e `fisiotube/conteudo20/exemplo/viagem_iceberg.json`.

## Checklist
- [ ] Rosto reconhecível e um só Rodrigo por tomada
- [ ] Falas F com boca em sincronia (ou gravadas de verdade)
- [ ] Nenhum texto gerado pela IA dentro das imagens
- [ ] Anatomia plausível, sem sangue ou cena chocante
- [ ] Cada número com fonte no rodapé e população sinalizada
- [ ] Termos por extenso na fala
- [ ] Créditos conferidos antes de cada lote
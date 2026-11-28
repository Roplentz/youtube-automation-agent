"""Render do formato "Miniatura Rodrigo" — 1080x1920, 30 fps.

Lê, na pasta de trabalho: o roteiro (viagem.json), plano.json (saída de `sync-viagem`), words.json
(transcrição da narração) e a narração (narracao.arquivo). Cada cena usa o seu `clip`:
  - tomada: vídeo gerado (ajustado ao tempo da fala: 0,7x a 1,6x, depois segura o último quadro);
  - fala: vídeo gravado ou do clone (sem mudar a velocidade).
Sem clip, a cena vira placeholder com etiqueta vermelha (retrato com zoom lento ou fundo escuro),
para a prévia continuar assistível enquanto as tomadas não existem.

Uso: python3 render_viagem.py [viagem.json] [--previa 3 11 30 ...]
Render completo exige revisão humana (gate.py); prévias de quadros, não.
"""
import json, os, re, subprocess, sys, tempfile, unicodedata
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1080, 1920, 30
OR = (255, 122, 61); INK = (245, 242, 238); MUTE = (190, 184, 190); RED = (235, 80, 70); GREEN = (60, 203, 127)
BG = (14, 13, 16); PILL = (20, 18, 22)
CORES = {'laranja': OR, 'branco': INK, 'verde': GREEN, 'vermelho': RED}
FONT_DIRS = [os.environ.get('CONTEUDO20_FONT_DIR', ''), '/usr/share/fonts/truetype/google-fonts',
             os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fonts'), 'C:/Windows/Fonts']
_fc = {}


def F(size, peso='Bold'):
    if (size, peso) not in _fc:
        for d in FONT_DIRS:
            p = os.path.join(d, f'Poppins-{peso}.ttf') if d else ''
            if p and os.path.exists(p):
                _fc[(size, peso)] = ImageFont.truetype(p, size)
                break
        else:
            sys.exit(f'Fonte Poppins-{peso}.ttf não encontrada. Instale Poppins ou defina CONTEUDO20_FONT_DIR.')
    return _fc[(size, peso)]


def norm(s): return re.sub(r'[^a-z0-9%]', '', unicodedata.normalize('NFD', str(s).lower()).encode('ascii', 'ignore').decode())
def cl(x, a=0.0, b=1.0): return max(a, min(b, x))


def ease(t, t0, d=0.35):
    if t0 is None: return 0.0
    x = cl((t - t0) / d)
    return x * x * (3 - 2 * x)


def duracao(path):
    return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]))


# ---------- base: um segmento por cena ----------
def segmento(c, cena_doc, retrato, out):
    ds = c['t1'] - c['t0']
    enc = ['-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', out]
    clip = c.get('clip')
    if clip and os.path.exists(clip):
        dc = duracao(clip)
        off = float(cena_doc.get('inicio_clip', 0))
        f = 1.0 if c['tipo'] == 'fala' else cl((dc - off) / ds, 0.7, 1.6)
        vf = (f'trim=start={off},setpts=(PTS-STARTPTS)/{f:.4f},scale={W}:{H}:force_original_aspect_ratio=increase,'
              f'crop={W}:{H},setsar=1,fps={FPS},tpad=stop_mode=clone:stop_duration=30,trim=duration={ds:.3f}')
        cmd = ['ffmpeg', '-v', 'error', '-y', '-i', clip, '-an', '-vf', vf] + enc
    elif c['tipo'] == 'fala' and retrato and os.path.exists(retrato):
        vf = (f"scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},"
              f"zoompan=z='1+0.0015*on':x='iw/2-(iw/zoom/2)':y='ih/3-(ih/zoom/3)':d=1:s={W}x{H}:fps={FPS}")
        cmd = ['ffmpeg', '-v', 'error', '-y', '-loop', '1', '-i', retrato, '-t', f'{ds:.3f}', '-vf', vf, '-r', str(FPS)] + enc
    else:
        cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'color=c=0x0E0D10:s={W}x{H}:r={FPS}:d={ds:.3f}'] + enc
    subprocess.run(cmd, check=True)


def montar_base(plano, doc, pasta):
    docs = {c['id']: c for c in doc['cenas']}
    lista = os.path.join(pasta, 'lista.txt')
    with open(lista, 'w') as f:
        for k, c in enumerate(plano['cenas']):
            out = os.path.join(pasta, f's{k:02d}.mp4')
            segmento(c, docs[c['id']], doc.get('personagem', {}).get('retrato'), out)
            f.write(f"file '{out}'\n")
    base = os.path.join(pasta, 'base.mp4')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', base], check=True)
    return base


# ---------- overlay ----------
def contorno(d, xy, s, sz, col, anchor='mm', peso='Bold', stroke=7):
    d.text(xy, s, font=F(sz, peso), fill=col, anchor=anchor, stroke_width=stroke, stroke_fill=(0, 0, 0))


def pill(d, cx, cy, s, a, col=INK, sz=44):
    if a <= 0: return
    tw = d.textlength(s, font=F(sz)); h = sz + 34; y = cy + (1 - a) * 30
    d.rounded_rectangle((cx - tw / 2 - 30, y - h / 2, cx + tw / 2 + 30, y + h / 2), h // 2, fill=PILL)
    d.text((cx, y), s, font=F(sz), fill=col, anchor='mm')


def seta(d, x, y, s, col):
    d.polygon([(x, y - s), (x - s * .6, y), (x - s * .22, y), (x - s * .22, y + s), (x + s * .22, y + s), (x + s * .22, y), (x + s * .6, y)], fill=col)


def desenhar_overlay(d, o, t):
    a = ease(t, o.get('t'))
    if a <= 0: return
    col = CORES.get(o.get('cor', 'branco'), INK); x = o.get('x', W / 2); y = o.get('y', 300)
    tp = o['tipo']
    if tp == 'titulo':
        sz = o.get('tamanho', 76)
        contorno(d, (x, y), o['texto'], sz, col, stroke=8)
        if o.get('seta'):
            seta(d, x + d.textlength(o['texto'], font=F(sz)) / 2 + 50, y, sz * .45, col)
        if o.get('linha2'):
            contorno(d, (x, y + sz * 1.1), o['linha2'], int(sz * .85), INK if col == OR else col, stroke=7)
    elif tp == 'pill':
        pill(d, x, y, o['texto'], a, col, o.get('tamanho', 44))
    elif tp == 'contador':
        k = cl((t - o['t']) / 1.2); v = o['valor'] * (1 - (1 - k) ** 3)
        num = f"{int(round(v)):,}".replace(',', '.') if o['valor'] >= 100 else str(int(round(v)))
        contorno(d, (x, y), f"{o.get('prefixo', '')}{num}{o.get('sufixo', '')}", o.get('tamanho', 150), OR if o.get('sufixo') else INK, stroke=10)
        if o.get('rotulo'): pill(d, x, y + 140, o['rotulo'], ease(t, o['t'] + .3), sz=40)
    elif tp == 'selo':
        if o.get('botao'):
            d.rounded_rectangle((170, y - 80, 910, y + 80), 80, fill=OR)
            d.text((W / 2, y), o['texto'], font=F(76), fill=BG, anchor='mm')
        else:
            contorno(d, (x, y), o['texto'], o.get('tamanho', 96), RED, stroke=9)
    elif tp == 'cards':
        for i, it in enumerate(o['itens']):
            ai = ease(t, it.get('t'))
            if ai <= 0: continue
            yy = o.get('y', 220) + i * 260; dx = (1 - ai) * 300
            d.rounded_rectangle((70 + dx, yy, 1010 + dx, yy + 220), 30, fill=PILL)
            d.text((120 + dx, yy + 70), it['titulo'], font=F(66), fill=OR, anchor='lm')
            d.text((120 + dx, yy + 150), it['sub'], font=F(34, 'Medium'), fill=INK, anchor='lm')


def rodape(d, s):
    w = d.textlength(s, font=F(26, 'Medium'))
    d.rounded_rectangle((30, 1400, 66 + w, 1446), 14, fill=(0, 0, 0))
    d.text((48, 1423), s, font=F(26, 'Medium'), fill=MUTE, anchor='lm')


def etiqueta(d, s):
    w = d.textlength(s, font=F(28))
    d.rounded_rectangle((W / 2 - w / 2 - 30, 60, W / 2 + w / 2 + 30, 112), 26, fill=(200, 40, 40))
    d.text((W / 2, 86), s, font=F(28), fill=INK, anchor='mm')


def legendas(words, destaques):
    ws = []
    for w in words:
        if w['w'].strip() in ('%',) and ws: ws[-1] = dict(ws[-1], w=ws[-1]['w'] + '%', e=w['e'])
        else: ws.append(dict(w))
    chunks, cur = [], []
    for w in ws:
        cur.append(w)
        if len(cur) == 3 or re.search(r'[.,:;?!]$', w['w']): chunks.append(cur); cur = []
    if cur: chunks.append(cur)
    dest = {norm(x) for x in destaques}

    def desenhar(d, t):
        for c in chunks:
            if c[0]['s'] - .05 <= t <= c[-1]['e'] + .15:
                txt = [re.sub(r'[.,:;?!]$', '', x['w']) for x in c]; f = F(64); sp = d.textlength(' ', font=f)
                x = W / 2 - (sum(d.textlength(p, font=f) for p in txt) + sp * (len(txt) - 1)) / 2
                for p in txt:
                    d.text((x, 1560), p, font=f, fill=OR if norm(p) in dest else INK, anchor='lm', stroke_width=7, stroke_fill=(0, 0, 0))
                    x += d.textlength(p, font=f) + sp
                return
    return desenhar


def montar_quadro(img, t, plano, legenda):
    d = ImageDraw.Draw(img)
    c = next((x for x in plano['cenas'] if x['t0'] <= t < x['t1']), plano['cenas'][-1])
    for o in c['overlays']: desenhar_overlay(d, o, t)
    if c.get('rodape'): rodape(d, c['rodape'])
    if not (c.get('clip') and os.path.exists(c['clip'])):
        etiqueta(d, c.get('etiqueta') or ('FALA · gravar ou gerar com o clone' if c['tipo'] == 'fala' else 'TOMADA PROVISÓRIA'))
    legenda(d, t)
    return img


def main(argv):
    arquivo = argv[0] if argv and not argv[0].startswith('--') else 'viagem.json'
    previa = [float(x) for x in argv[argv.index('--previa') + 1:]] if '--previa' in argv else None
    doc = json.load(open(arquivo, encoding='utf-8'))
    if previa is None:
        from gate import enforce
        enforce(arquivo, 'viagem')   # render completo exige revisão humana, mesmo fora do CLI
    plano = json.load(open('plano.json', encoding='utf-8'))
    words = json.load(open('words.json', encoding='utf-8'))
    legenda = legendas(words, doc.get('destaques', []))
    tmp = tempfile.mkdtemp(prefix='viagem_')
    base = montar_base(plano, doc, tmp)
    n = W * H * 3
    if previa is not None:
        os.makedirs('previa', exist_ok=True)
        for t in previa:
            r = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(t), '-i', base, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True)
            img = montar_quadro(Image.frombytes('RGB', (W, H), r.stdout[:n]), t, plano, legenda)
            img.save(f'previa/previa_{t:05.1f}.jpg', quality=85)
        print(f'{len(previa)} quadro(s) em previa/')
        return
    saida = f"{doc.get('slug', 'viagem')}_rascunho.mp4"
    src = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', base, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
    out = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                            '-i', doc['narracao']['arquivo'], '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
                            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', saida], stdin=subprocess.PIPE)
    i = 0
    while True:
        buf = src.stdout.read(n)
        if len(buf) < n: break
        out.stdin.write(montar_quadro(Image.frombytes('RGB', (W, H), buf), i / FPS, plano, legenda).tobytes()); i += 1
    out.stdin.close(); out.wait()
    print(f'{saida}: {i / FPS:.1f} s')


if __name__ == '__main__':
    main(sys.argv[1:])

import { createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import { formatarData, formatarNumero, paraCSV } from './lista.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const hash = s => createHash('sha256').update(s).digest();

export function criarPainel({ lista, wpp, senha }) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/saude', (_req, res) => res.json({ ok: true, whatsapp: wpp.status }));

  // Com senha: publicado na internet. Sem senha: só este computador acessa (ver index.js),
  // e o Host é conferido para outro site não ler a lista por um domínio apontado para cá.
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!senha) {
      return ['localhost', '127.0.0.1'].includes(req.hostname) ? next() : res.sendStatus(403);
    }
    const [tipo, token = ''] = (req.headers.authorization || '').split(' ');
    const texto = Buffer.from(token, 'base64').toString();
    const enviada = texto.slice(texto.indexOf(':') + 1);
    if (tipo === 'Basic' && timingSafeEqual(hash(enviada), hash(senha))) return next();
    res.set('WWW-Authenticate', 'Basic realm="Lista de grupos", charset="UTF-8"').status(401).send('Senha necessária');
  });

  // Muda quando chega QR, grupo ou entrada nova; a página consulta e se atualiza.
  const versao = () => hash(JSON.stringify([
    wpp.status, wpp.qr, lista.entradas, Object.entries(lista.grupos).map(([id, g]) => [id, g.nome, g.monitorado])
  ])).toString('hex');
  app.get('/versao', (_req, res) => res.type('text').send(versao()));

  app.get('/', async (req, res, next) => {
    try {
      const grupo = typeof req.query.grupo === 'string' ? req.query.grupo : '';
      const qr = wpp.qr && await QRCode.toDataURL(wpp.qr, { width: 300, margin: 1 });
      res.send(pagina({ lista, status: wpp.status, qr, grupo, versao: versao() }));
    } catch (err) { next(err); }
  });

  app.post('/grupos', express.urlencoded({ extended: false, limit: '1mb', parameterLimit: 5000 }), async (req, res, next) => {
    // Impede que outro site envie este formulário usando a senha salva no navegador.
    if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return res.sendStatus(403);
    try {
      lista.definirMonitorados([req.body.grupo ?? []].flat());
      await wpp.sincronizar();
      res.redirect(303, '/');
    } catch (err) { next(err); }
  });

  app.get('/lista.csv', (req, res) => {
    const grupo = typeof req.query.grupo === 'string' ? req.query.grupo : '';
    res.attachment('entradas-grupos.csv').type('text/csv; charset=utf-8').send(paraCSV(lista.listar(grupo)));
  });

  return app;
}

const STATUS = {
  'conectado': 'WhatsApp conectado',
  'conectando': 'Conectando ao WhatsApp',
  'aguardando-qr': 'Esperando leitura do QR',
  'substituido': 'Sessão aberta em outro lugar: reinicie o serviço'
};

function pagina({ lista, status, qr, grupo, versao }) {
  const grupos = Object.entries(lista.grupos).sort((a, b) => a[1].nome.localeCompare(b[1].nome, 'pt-BR'));
  const linhas = lista.listar(grupo);
  const comRegistro = grupos.filter(([id, g]) => g.monitorado || lista.entradas.some(e => e.grupoId === id));
  const numeros = [...new Set(linhas.map(l => l.numero).filter(Boolean))];
  const algumLigado = grupos.some(([, g]) => g.monitorado);

  const conectar = qr ? `
  <section class="painel conectar">
    <div>
      <h2>Conecte seu WhatsApp</h2>
      <p>No celular, abra Configurações, toque em Dispositivos conectados, depois em Conectar dispositivo, e aponte a câmera para este código.</p>
    </div>
    <img src="${qr}" width="300" height="300" alt="QR code para conectar o WhatsApp">
  </section>` : '';

  const escolha = grupos.length ? `
  <details class="painel" ${algumLigado ? '' : 'open'}>
    <summary>Escolha o grupo para captar <span>${grupos.filter(([, g]) => g.monitorado).length} de ${grupos.length} captando</span></summary>
    <form method="post" action="/grupos">
      <div class="grupos">${grupos.map(([id, g]) => `
        <label><input type="checkbox" name="grupo" onchange="this.form.submit()" value="${esc(id)}" ${g.monitorado ? 'checked' : ''}><span>${esc(g.nome)}</span></label>`).join('')}
      </div>
    </form>
  </details>` : '';

  const tabela = linhas.length ? `
    <div class="rolagem"><table>
      <thead><tr><th>Telefone</th><th>Grupo</th><th>Entrou em</th><th>Saiu em</th></tr></thead>
      <tbody>${linhas.map(l => `
        <tr><td>${l.numero ? esc(formatarNumero(l.numero)) : '<i>oculto pelo WhatsApp</i>'}</td><td>${esc(l.grupo)}</td><td>${formatarData(l.entrouEm)}${l.origem === 'recuperado' ? ' <small>recuperado</small>' : ''}</td><td>${formatarData(l.saiuEm) || '–'}</td></tr>`).join('')}
      </tbody></table></div>` : `
    <p class="vazio">${algumLigado ? 'Captando. Quem entrar no grupo a partir de agora aparece aqui.' : 'Marque o grupo e a captação começa na hora.'}</p>`;

  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Entradas nos grupos</title>
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Albert+Sans:wght@300;400;600&display=swap" rel="stylesheet">
<style>
:root{--bg:#f1f4ee;--surface:#fafbf7;--line:#1c33241a;--text:#14231a;--muted:#5b685f;--accent:#1d6b43;--mola:cubic-bezier(.16,1,.3,1)}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:400 16px/1.45 "Albert Sans",sans-serif}
main{max-width:1080px;margin:auto;padding:56px 24px 96px}
h1,h2{font-weight:300;letter-spacing:-.035em;line-height:1.02;text-wrap:balance;margin:0}
h1{font-size:clamp(34px,5vw,56px)} h1 b{font-weight:600} h2{font-size:30px}
p{text-wrap:pretty;color:var(--muted)}
header{display:flex;justify-content:space-between;align-items:end;gap:24px;flex-wrap:wrap;margin-bottom:40px}
.status{color:var(--muted)} .status::before{content:"";display:inline-block;width:9px;height:9px;border-radius:50%;background:#b98a2c;margin-right:9px}
.status.conectado::before{background:var(--accent)}
.painel{background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:28px 32px;margin-bottom:20px}
.conectar{display:flex;justify-content:space-between;align-items:center;gap:40px} .conectar p{max-width:440px} .conectar img{border-radius:12px;max-width:100%;height:auto}
summary{cursor:pointer;font-size:20px;letter-spacing:-.02em} summary span{color:var(--muted);font-size:16px;margin-left:8px}
.grupos{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:4px 24px;margin:20px 0 0;max-height:360px;overflow:auto}
label{display:flex;gap:10px;align-items:center;padding:8px 0;min-width:0;overflow-wrap:anywhere} input{accent-color:var(--accent);width:18px;height:18px;flex:none}
.botao,select{font:inherit;height:48px;border-radius:12px;padding:0 20px;border:1px solid var(--line);background:var(--surface);color:var(--text)}
.botao{display:inline-flex;align-items:center;background:var(--accent);color:#fff;font-weight:600;text-decoration:none;cursor:pointer;transition:translate .7s var(--mola),background .5s}
.botao.leve{background:none;color:var(--text)} .botao:disabled{opacity:.45;cursor:default}
@media(hover:hover){.botao:not(:disabled):hover{translate:0 -2px}}
:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.barra{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:44px 0 16px} .barra h2{margin-right:auto} select{max-width:260px}
.rolagem{overflow-x:auto} table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th{text-align:left;font-weight:400;color:var(--muted)} th,td{padding:14px 16px 14px 0;border-bottom:1px solid var(--line);white-space:nowrap} td:first-child{font-weight:600} td:nth-child(2){white-space:normal;min-width:160px}
small,i{color:var(--muted);font-weight:400}
.vazio{padding:32px 0;border-top:1px solid var(--line)}
@media(max-width:680px){main{padding-top:36px}.conectar{flex-direction:column;align-items:start}.painel{padding:22px}.barra h2{width:100%}select{max-width:100%;width:100%}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body><main>
<header><h1>Quem <b>entrou</b> nos seus grupos</h1><div class="status ${esc(status)}">${esc(STATUS[status])}</div></header>
${conectar}${escolha}
<section>
  <div class="barra"><h2>${linhas.length} ${linhas.length === 1 ? 'entrada' : 'entradas'}</h2>
    <form><select name="grupo" aria-label="Filtrar por grupo" onchange="this.form.submit()"><option value="">Todos os grupos</option>${comRegistro.map(([id, g]) => `<option value="${esc(id)}" ${id === grupo ? 'selected' : ''}>${esc(g.nome)}</option>`).join('')}</select></form>
    <button class="botao leve" id="copiar" data-numeros="${numeros.join('\n')}" ${numeros.length ? '' : 'disabled'}>Copiar números</button>
    <a class="botao" href="/lista.csv?grupo=${encodeURIComponent(grupo)}">Baixar planilha</a>
  </div>${tabela}
</section></main>
<script>
const b=document.getElementById('copiar');
b.onclick=async()=>{try{await navigator.clipboard.writeText(b.dataset.numeros);b.textContent='Números copiados'}catch{b.textContent='Não deu para copiar'}setTimeout(()=>b.textContent='Copiar números',2000)};
setInterval(async()=>{try{const r=await fetch('/versao');if(r.ok&&await r.text()!=='${versao}')location.reload()}catch{}},2000);
</script></body></html>`;
}

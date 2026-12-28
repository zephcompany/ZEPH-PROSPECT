import fs from 'node:fs';
import path from 'node:path';

// "5511999999999:3@s.whatsapp.net" -> { numero: "5511999999999", lid: null }
// O WhatsApp pode mandar um LID (ID oculto) no lugar do telefone; os dois são guardados.
export function pessoaDe(participante) {
  const jids = typeof participante === 'string'
    ? [participante]
    : [participante.id, participante.phoneNumber, participante.lid];
  const pessoa = { numero: null, lid: null };
  for (const jid of jids) {
    if (!jid) continue;
    const [usuario, servidor] = jid.split('@');
    const id = usuario.split(':')[0];
    if (servidor === 's.whatsapp.net' || servidor === 'c.us') pessoa.numero ??= id;
    else if (servidor === 'lid') pessoa.lid ??= id;
  }
  return pessoa;
}

const mesma = (a, b) =>
  Boolean((a.numero && a.numero === b.numero) || (a.lid && a.lid === b.lid));

export function formatarNumero(numero) {
  if (!numero) return '';
  const br = numero.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return br ? `+55 ${br[1]} ${br[2]}-${br[3]}` : `+${numero}`;
}

export class Lista {
  constructor(arquivo) {
    this.arquivo = arquivo;
    this.grupos = {};
    this.entradas = [];
    // Arquivo corrompido derruba o serviço de propósito: seguir em frente apagaria a lista.
    if (fs.existsSync(arquivo)) {
      const dados = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
      this.grupos = dados.grupos;
      this.entradas = dados.entradas;
    }
  }

  salvar() {
    fs.mkdirSync(path.dirname(this.arquivo), { recursive: true });
    const tmp = `${this.arquivo}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ grupos: this.grupos, entradas: this.entradas }, null, 2));
    fs.renameSync(tmp, this.arquivo);
  }

  monitorado(grupoId) {
    return Boolean(this.grupos[grupoId]?.monitorado);
  }

  definirMonitorados(ids) {
    for (const [id, grupo] of Object.entries(this.grupos)) {
      const ligado = ids.includes(id);
      // Ao religar, a foto dos membros é refeita: quem entrou com o grupo desligado não conta.
      if (ligado !== grupo.monitorado) grupo.membros = null;
      grupo.monitorado = ligado;
    }
    this.salvar();
  }

  // Compara os membros atuais com a última foto do grupo. É o que recupera
  // quem entrou enquanto o serviço estava fora do ar.
  sincronizar(grupoId, nome, participantes, agora = new Date()) {
    const grupo = (this.grupos[grupoId] ??= { nome, monitorado: false, membros: null });
    grupo.nome = nome;
    if (!grupo.monitorado) return this.salvar();

    const atuais = participantes.map(pessoaDe).filter(p => p.numero || p.lid);
    for (const pessoa of atuais) this.#completarNumero(pessoa);

    if (grupo.membros) {
      for (const pessoa of atuais) {
        if (!grupo.membros.some(m => mesma(m, pessoa))) this.#anotar(grupoId, pessoa, 'recuperado', agora);
      }
      for (const membro of grupo.membros) {
        if (!atuais.some(p => mesma(p, membro))) this.#anotarSaida(grupoId, membro, agora);
      }
    }
    grupo.membros = atuais;
    this.salvar();
  }

  entrou(grupoId, pessoa, agora = new Date()) {
    if (!this.monitorado(grupoId)) return false;
    const grupo = this.grupos[grupoId];
    this.#completarNumero(pessoa);
    // Já está na foto do grupo: evento repetido.
    if (grupo.membros?.some(m => mesma(m, pessoa))) return false;
    grupo.membros?.push(pessoa);
    this.#anotar(grupoId, pessoa, 'ao vivo', agora);
    this.salvar();
    return true;
  }

  saiu(grupoId, pessoa, agora = new Date()) {
    if (!this.monitorado(grupoId)) return;
    const grupo = this.grupos[grupoId];
    if (grupo.membros) grupo.membros = grupo.membros.filter(m => !mesma(m, pessoa));
    this.#anotarSaida(grupoId, pessoa, agora);
    this.salvar();
  }

  listar(grupoId) {
    return this.entradas
      .filter(e => !grupoId || e.grupoId === grupoId)
      .map(e => ({ ...e, grupo: this.grupos[e.grupoId]?.nome ?? e.grupoId }))
      .sort((a, b) => b.entrouEm.localeCompare(a.entrouEm));
  }

  // Uma linha por pessoa em cada grupo: quem sai e volta soma em "vezes".
  #anotar(grupoId, pessoa, origem, agora) {
    const entrouEm = agora.toISOString();
    const linha = this.entradas.find(e => e.grupoId === grupoId && mesma(e, pessoa));
    if (!linha) {
      this.entradas.push({ grupoId, ...pessoa, entrouEm, saiuEm: null, vezes: 1, origem });
    } else if (linha.saiuEm) {
      Object.assign(linha, { entrouEm, saiuEm: null, vezes: linha.vezes + 1, origem });
    }
  }

  #anotarSaida(grupoId, pessoa, agora) {
    const linha = this.entradas.find(e => e.grupoId === grupoId && mesma(e, pessoa));
    if (linha && !linha.saiuEm) linha.saiuEm = agora.toISOString();
  }

  #completarNumero(pessoa) {
    if (!pessoa.numero || !pessoa.lid) return;
    for (const e of this.entradas) {
      if (mesma(e, pessoa)) Object.assign(e, { numero: pessoa.numero, lid: pessoa.lid });
    }
  }
}

const FUSO = process.env.FUSO || 'America/Sao_Paulo';
export const formatarData = iso =>
  iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: FUSO, dateStyle: 'short', timeStyle: 'short' }).replace(',', '') : '';

function celula(valor) {
  let texto = String(valor ?? '');
  // Nome de grupo começando com = + - @ viraria fórmula no Excel.
  if (/^[=+\-@\t\r]/.test(texto) && !/^\+[\d -]+$/.test(texto)) texto = `'${texto}`;
  return `"${texto.replaceAll('"', '""')}"`;
}

// BOM + ponto e vírgula: abre certo no Excel em português.
export function paraCSV(linhas) {
  const cabecalho = ['Número', 'Telefone', 'Grupo', 'Entrou em', 'Saiu em', 'Vezes', 'Registro'];
  const corpo = linhas.map(l => [
    l.numero, formatarNumero(l.numero), l.grupo, formatarData(l.entrouEm), formatarData(l.saiuEm), l.vezes, l.origem
  ]);
  return '\uFEFF' + [cabecalho, ...corpo].map(c => c.map(celula).join(';')).join('\r\n') + '\r\n';
}

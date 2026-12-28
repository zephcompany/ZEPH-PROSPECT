import fs from 'node:fs';
import makeWASocket, { Browsers, DisconnectReason, fetchLatestWaWebVersion, useMultiFileAuthState } from 'baileys';
import pino from 'pino';
import { pessoaDe } from './lista.js';

export class WhatsApp {
  constructor(lista, pastaSessao) {
    this.lista = lista;
    this.pastaSessao = pastaSessao;
    this.status = 'conectando';
    this.qr = null;
    this.tentativas = 0;
    this.fila = Promise.resolve();
  }

  iniciar() {
    return this.#abrir().catch(err => {
      console.error('[WPP] Falha ao iniciar:', err.message);
      this.#reiniciar(30_000);
    });
  }

  async #abrir() {
    const { state, saveCreds } = await useMultiFileAuthState(this.pastaSessao);
    const sock = makeWASocket({
      auth: state,
      ...(this.versao && { version: this.versao }),
      logger: pino({ level: 'silent' }),
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false, // o celular continua recebendo notificações
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false
    });
    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', u => this.#conexao(u));
    sock.ev.on('group-participants.update', u => this.#enfileirar(() => this.#participantes(u)));
    sock.ev.on('groups.upsert', () => this.sincronizar());
  }

  sincronizar() {
    return this.#enfileirar(async () => {
      if (this.status !== 'conectado') return;
      const grupos = await this.sock.groupFetchAllParticipating();
      for (const g of Object.values(grupos)) {
        if (g.isCommunity) continue;
        const participantes = [];
        for (const p of g.participants) {
          participantes.push(this.lista.monitorado(g.id) ? await this.#comTelefone(p) : p);
        }
        this.lista.sincronizar(g.id, g.subject, participantes);
      }
    });
  }

  // Um evento por vez, para a sincronização e o "ao vivo" não se atropelarem.
  #enfileirar(tarefa) {
    this.fila = this.fila.then(tarefa).catch(err => console.error('[WPP] Erro:', err.message));
    return this.fila;
  }

  async #comTelefone(participante) {
    const pessoa = pessoaDe(participante);
    if (pessoa.numero || !pessoa.lid) return participante;
    const pn = await this.sock.signalRepository.lidMapping.getPNForLID(`${pessoa.lid}@lid`).catch(() => null);
    return pn ? { ...participante, phoneNumber: pn } : participante;
  }

  async #participantes({ id, participants, action }) {
    if (!this.lista.monitorado(id) || (action !== 'add' && action !== 'remove')) return;
    for (const p of participants) {
      const pessoa = pessoaDe(await this.#comTelefone(p));
      if (!pessoa.numero && !pessoa.lid) continue;
      if (action === 'remove') this.lista.saiu(id, pessoa);
      else if (this.lista.entrou(id, pessoa)) console.log('[WPP] Nova entrada registrada');
    }
  }

  #conexao({ connection, lastDisconnect, qr }) {
    if (qr) {
      this.qr = qr;
      this.status = 'aguardando-qr';
    }
    if (connection === 'open') {
      this.qr = null;
      this.status = 'conectado';
      this.tentativas = 0;
      console.log('[WPP] Conectado');
      this.sincronizar();
    }
    if (connection === 'close') {
      const codigo = lastDisconnect?.error?.output?.statusCode;
      this.qr = null;
      console.log(`[WPP] Conexão fechada (código ${codigo})`);
      if (codigo === DisconnectReason.connectionReplaced) {
        this.status = 'substituido';
        return;
      }
      this.status = 'conectando';
      if (codigo === DisconnectReason.loggedOut) fs.rmSync(this.pastaSessao, { recursive: true, force: true });
      // 405: o WhatsApp recusou a versão embutida na biblioteca; busca a atual e tenta de novo.
      if (codigo === 405) {
        fetchLatestWaWebVersion().then(r => { if (r.isLatest) this.versao = r.version; }).catch(() => {});
      }
      // Depois de ler o QR o WhatsApp sempre pede um reinício imediato.
      const espera = codigo === DisconnectReason.restartRequired ? 0 : Math.min(60_000, 2_000 * 2 ** this.tentativas++);
      this.#reiniciar(espera);
    }
  }

  #reiniciar(espera) {
    setTimeout(() => this.iniciar(), espera);
  }
}

import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mock, test } from 'node:test';

const G = '1203@g.us';
const DisconnectReason = { loggedOut: 401, connectionReplaced: 440, restartRequired: 515 };
let sockets = [];
let membros = [{ id: '1@lid', phoneNumber: '5511900000001@s.whatsapp.net' }];

mock.module('baileys', {
  defaultExport: opcoes => {
    const sock = {
      opcoes,
      ev: new EventEmitter(),
      groupFetchAllParticipating: async () => ({ [G]: { id: G, subject: 'Grupo', participants: membros } }),
      signalRepository: { lidMapping: { getPNForLID: async lid => (lid === '3@lid' ? '5511900000003:0@s.whatsapp.net' : null) } }
    };
    sockets.push(sock);
    return sock;
  },
  namedExports: {
    Browsers: { ubuntu: () => [] },
    DisconnectReason,
    fetchLatestWaWebVersion: async () => ({ version: [2, 3000, 1], isLatest: true }),
    useMultiFileAuthState: async () => ({ state: {}, saveCreds() {} })
  }
});

const { Lista } = await import('./lista.js');
const { WhatsApp } = await import('./whatsapp.js');
const fecha = codigo => ({ connection: 'close', lastDisconnect: { error: { output: { statusCode: codigo } } } });

test('do QR ao registro das entradas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpp-'));
  const lista = new Lista(path.join(dir, 'lista.json'));
  const wpp = new WhatsApp(lista, path.join(dir, 'sessao'));
  await wpp.iniciar();

  sockets[0].ev.emit('connection.update', { qr: 'abc' });
  assert.equal(wpp.status, 'aguardando-qr');
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  await wpp.fila;
  assert.equal(wpp.qr, null);
  lista.definirMonitorados([G]);
  await wpp.sincronizar();
  assert.equal(lista.entradas.length, 0);

  const evento = (action, p) => sockets[0].ev.emit('group-participants.update', { id: G, action, participants: [p] });
  evento('add', { id: '2@lid', phoneNumber: '5511900000002@s.whatsapp.net' });
  evento('add', { id: '3@lid' });
  evento('promote', { id: '4@lid' });
  evento('remove', { id: '2@lid' });
  await wpp.fila;
  assert.deepEqual(lista.entradas.map(e => e.numero), ['5511900000002', '5511900000003']);
  assert.ok(lista.entradas[0].saiuEm);
});

test('reconecta quando deve e para quando outra sessão assume', async () => {
  sockets = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpp-'));
  const sessao = path.join(dir, 'sessao');
  const wpp = new WhatsApp(new Lista(path.join(dir, 'lista.json')), sessao);
  await wpp.iniciar();
  sockets[0].ev.emit('connection.update', fecha(DisconnectReason.restartRequired));
  await new Promise(r => setTimeout(r, 50));
  assert.equal(sockets.length, 2);
  sockets[1].ev.emit('connection.update', fecha(DisconnectReason.connectionReplaced));
  await new Promise(r => setTimeout(r, 50));
  assert.equal(sockets.length, 2);
  assert.equal(wpp.status, 'substituido');
});

test('versão recusada: reconecta com a versão atual do WhatsApp Web', async () => {
  sockets = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wpp-'));
  const wpp = new WhatsApp(new Lista(path.join(dir, 'lista.json')), path.join(dir, 'sessao'));
  await wpp.iniciar();
  sockets[0].ev.emit('connection.update', fecha(405));
  await new Promise(r => setTimeout(r, 2200));
  assert.deepEqual(sockets[1].opcoes.version, [2, 3000, 1]);
});

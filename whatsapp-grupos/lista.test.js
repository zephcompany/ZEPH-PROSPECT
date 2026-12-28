import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Lista, formatarNumero, paraCSV, pessoaDe } from './lista.js';

const G = '1203@g.us';
const pn = n => ({ id: `${n}@s.whatsapp.net` });
const arquivo = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lista-')), 'lista.json');

function nova(membros = [pn('5511900000001')]) {
  const l = new Lista(arquivo());
  l.sincronizar(G, 'Grupo', []);
  l.definirMonitorados([G]);
  l.sincronizar(G, 'Grupo', membros);
  return l;
}

test('extrai telefone e LID em qualquer formato', () => {
  assert.deepEqual(pessoaDe('5511999999999:3@s.whatsapp.net'), { numero: '5511999999999', lid: null });
  assert.deepEqual(pessoaDe({ id: '77@lid', phoneNumber: '5511999999999@s.whatsapp.net' }), { numero: '5511999999999', lid: '77' });
});

test('membros antigos não entram na lista; novos entram uma vez só', () => {
  const l = nova();
  assert.equal(l.entradas.length, 0);
  assert.equal(l.entrou(G, pessoaDe(pn('5511900000002'))), true);
  assert.equal(l.entrou(G, pessoaDe(pn('5511900000002'))), false);
  assert.equal(l.entradas.length, 1);
});

test('recupera quem entrou e saiu com o serviço fora do ar', () => {
  const l = nova();
  l.entrou(G, pessoaDe(pn('5511900000002')));
  const reaberta = new Lista(l.arquivo);
  reaberta.sincronizar(G, 'Grupo', [pn('5511900000001'), pn('5511900000003')]);
  assert.ok(reaberta.entradas.find(e => e.numero === '5511900000002').saiuEm);
  assert.equal(reaberta.entradas.find(e => e.numero === '5511900000003').origem, 'recuperado');
});

test('quem sai e volta soma na mesma linha', () => {
  const l = nova();
  const p = pessoaDe(pn('5511900000002'));
  l.entrou(G, p); l.saiu(G, p); l.entrou(G, p);
  assert.equal(l.entradas.length, 1);
  assert.equal(l.entradas[0].vezes, 2);
  assert.equal(l.entradas[0].saiuEm, null);
});

test('completa o telefone de quem chegou só com LID', () => {
  const l = nova();
  l.entrou(G, pessoaDe('77@lid'));
  l.sincronizar(G, 'Grupo', [pn('5511900000001'), { id: '77@lid', phoneNumber: '5511900000002@s.whatsapp.net' }]);
  assert.equal(l.entradas.length, 1);
  assert.equal(l.entradas[0].numero, '5511900000002');
});

test('ignora grupo desligado e quem entrou enquanto ele estava desligado', () => {
  const l = nova();
  l.definirMonitorados([]);
  assert.equal(l.entrou(G, pessoaDe(pn('5511900000002'))), false);
  l.definirMonitorados([G]);
  l.sincronizar(G, 'Grupo', [pn('5511900000001'), pn('5511900000002')]);
  assert.equal(l.entradas.length, 0);
});

test('CSV escapa aspas e neutraliza fórmulas', () => {
  const csv = paraCSV([{ numero: '5511900000002', grupo: '=A1 "x"', entrouEm: '2026-01-01T12:00:00Z', vezes: 1, origem: 'ao vivo' }]);
  assert.match(csv, /"'=A1 ""x"""/);
  assert.match(csv, /"\+55 11 90000-0002"/);
  assert.equal(formatarNumero('351912345678'), '+351912345678');
});

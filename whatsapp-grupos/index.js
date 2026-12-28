import path from 'node:path';
import { Lista } from './lista.js';
import { criarPainel } from './painel.js';
import { WhatsApp } from './whatsapp.js';

const DATA_DIR = process.env.DATA_DIR || './dados';
const PORT = process.env.PORT || 3000;
const senha = process.env.PAINEL_SENHA;

if (!senha) {
  console.error('Defina a variável PAINEL_SENHA: o painel mostra telefones e o QR da sua conta.');
  process.exit(1);
}

const lista = new Lista(path.join(DATA_DIR, 'lista.json'));
const wpp = new WhatsApp(lista, path.join(DATA_DIR, 'sessao'));

criarPainel({ lista, wpp, senha }).listen(PORT, () => console.log(`Painel na porta ${PORT}`));
await wpp.iniciar();

// Confere a lista de tempos em tempos: pega eventos perdidos e telefones revelados depois.
setInterval(() => wpp.sincronizar(), 30 * 60_000);

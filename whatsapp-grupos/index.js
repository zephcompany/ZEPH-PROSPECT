import path from 'node:path';
import { Lista } from './lista.js';
import { criarPainel } from './painel.js';
import { WhatsApp } from './whatsapp.js';

const DATA_DIR = process.env.DATA_DIR || './dados';
const PORT = process.env.PORT || 3000;
const senha = process.env.PAINEL_SENHA;

// Sem senha o painel só abre neste computador: ele mostra telefones e o QR da sua conta.
const host = senha ? '0.0.0.0' : '127.0.0.1';

const lista = new Lista(path.join(DATA_DIR, 'lista.json'));
const wpp = new WhatsApp(lista, path.join(DATA_DIR, 'sessao'));

const servidor = criarPainel({ lista, wpp, senha }).listen(PORT, host, () => console.log(`Painel pronto: http://localhost:${PORT}`));
servidor.on('error', err => {
  console.error(err.code === 'EADDRINUSE'
    ? `A porta ${PORT} já está em uso. O programa já está aberto em outro terminal?`
    : err.message);
  process.exit(1);
});
servidor.on('listening', () => wpp.iniciar());

// Confere a lista de tempos em tempos: pega eventos perdidos e telefones revelados depois.
setInterval(() => wpp.sincronizar(), 30 * 60_000);

# Lista de entradas nos grupos de WhatsApp

Registra o telefone de toda pessoa que entra nos grupos escolhidos. O painel mostra a lista, copia os números e baixa a planilha (CSV).

Serviço separado do `server.js` da raiz (login Kiwify): um não afeta o outro.

## Rodar no computador

Precisa de Node 20 ou mais novo.

```bash
cd whatsapp-grupos
npm install
npm start
```

1. Abra http://localhost:3000 e leia o QR.
2. Os grupos em que você está aparecem na tela. Se entrar em outro depois, ele aparece sozinho.
3. Marque o grupo que quer captar. Começa na hora e só vale para os marcados: dos outros, só o nome é guardado.

Sem `PAINEL_SENHA`, o painel só abre neste computador. Deixe o terminal aberto e o computador ligado enquanto capta. A conexão e a lista ficam na pasta `dados`, então não precisa ler o QR de novo ao reiniciar.

## Colocar no Railway

1. No projeto, crie um **novo serviço** a partir deste repositório.
2. Em Settings, defina **Root Directory** como `/whatsapp-grupos`.
3. Adicione um **Volume** montado em `/data`. Sem ele, cada deploy apaga a lista e pede o QR de novo.
4. Crie as variáveis `PAINEL_SENHA` (obrigatória aqui: sem ela o painel não abre pela internet) e `DATA_DIR=/data`.
5. Gere um domínio, abra, leia o QR e marque os grupos.

Use uma única réplica: duas cópias derrubam a sessão uma da outra.

## Como funciona

- Quem já estava no grupo quando você o marcou não entra na lista, só quem chega depois.
- Se o serviço cair, ao voltar ele compara os membros e registra quem entrou no intervalo como "recuperado" (a data é a da volta). Quem entrou e saiu nesse intervalo pode não aparecer.
- O WhatsApp às vezes esconde o telefone e manda só um ID. A linha aparece como "oculto pelo WhatsApp" e é completada se o número for revelado depois.
- `FUSO` muda o fuso das datas (padrão `America/Sao_Paulo`).

## Cuidados

- Usa o Baileys, biblioteca não oficial que se conecta como o WhatsApp Web. O WhatsApp pode bloquear números que usam automação; prefira um número secundário que esteja nos grupos. Este serviço só lê, não envia mensagens.
- Telefone é dado pessoal (LGPD): avise no grupo e só mande mensagem para quem autorizou.

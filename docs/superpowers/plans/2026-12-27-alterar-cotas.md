# Alterar cotas e valores: plano

**Spec:** `docs/superpowers/specs/2026-12-27-alterar-cotas-design.md`

**Restrições:** textos em português simples; valores em centavos; toda mudança no histórico; nada de valor no histórico da vaquinha.

- [x] **1. Banco:** `server/migrations/009_alterar_cotas.sql`: `devolucoes`, `convidados.cotas`, situação `ajustado`.
- [x] **2. Bolão:** `PUT /api/participacoes/:id` aceita quem já pagou; `POST /api/publico/participacao/:token/remover`; `POST /api/boloes/devolucoes/:id {feita}`; `totais.aDevolver`.
- [x] **3. Eventos:** `PUT /api/despesas/:id`, `PUT /api/convidados/:id/cotas`, `PUT /api/pagamentos/:id {valor}`, `POST /api/publico/convidado/:token/pedidos/:id/retirar`, `POST /api/eventos/devolucoes/:id {feita}`.
- [x] **4. Telas:** Bolão, página pessoal do bolão, Evento, página pessoal do evento. Peça nova: `src/ui/devolucoes.tsx`.
- [x] **5. Versão 0.7.0:** package, lock, compose, README, CHANGELOG.

**Atenção (cada um com teste em `tests/alterar-cotas.test.ts`):** pedido aprovado antes da alteração; devolução pendente ao desfazer o pagamento; outra pessoa ou outra turma tentando alterar; mudança depois do sorteio ou com contas fechadas; valor da vaquinha no histórico.

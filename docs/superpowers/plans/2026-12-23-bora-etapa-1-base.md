# BORA etapa 1: base — plano de implementação

> **Para quem executa:** use superpowers:executing-plans, tarefa por tarefa. Os passos usam `- [ ]`.

**Objetivo:** transformar o Cota Certa em BORA, com contas, turmas, convites, isolamento por turma e agenda, mantendo Bolões e Resultados funcionando.

**Arquitetura:** `grupos` vira `turmas`, e `pessoas` passa a ser também o vínculo da conta com a turma (`usuario_id`, `papel`). Toda rota de turma passa por `acessar()` e roda em `db.turma()`, que troca para o papel `bora_app` e liga as regras de linha do PostgreSQL. A agenda lê os módulos; não há cópia dos dados do bolão.

**Tecnologia:** Node 24, Fastify 5, PostgreSQL 17 (PGlite nos testes), React 19, Tailwind 4. Nenhuma dependência nova.

**Projeto:** `docs/superpowers/specs/2026-12-23-bora-design.md`

## Regras gerais
- Texto da interface em português do Brasil, com "turma" no lugar de "grupo".
- `MODO` aceita `privado` (padrão) ou `publico`. Nesta etapa, `publico` só roda em teste: o servidor recusa iniciar, porque faltam e-mail e regras (etapa 6).
- Criar turma: no privado, só o dono do servidor; no público, conta com `organizador`.
- No público: 5 turmas por conta e 50 pessoas por turma.
- Convite vale 7 dias, pode ser cancelado; nominal vale uma vez.
- Links `/b/` e `/p/` existentes continuam funcionando.
- Não-membro recebe 404. Membro sem permissão recebe 403.

## Pontos de atenção
- Conta já existente abre convite: entra na turma sem criar outra conta (tarefa 3).
- Convite geral usado por quem já está na turma: não duplica a pessoa (tarefa 3).
- Último administrador tenta sair ou se rebaixar: recusa (tarefa 3).
- Banco antigo em que o organizador também é contato, com o mesmo e-mail: liga ao contato, sem duplicar (tarefa 1).
- Membro que organiza um bolão com o Pix da turma apontando para outra pessoa: pode informar outra chave, e a troca entra no histórico (tarefa 4).

### Tarefa 1: banco com turmas e isolamento
**Arquivos:** criar `server/migrations/002_turmas.sql`, `tests/isolamento.test.ts`; alterar `server/db.ts`, `scripts/pglite.ts`
**Produz:** `Banco.turma<T>(turmaId: string, fn: (q: Consulta) => Promise<T>): Promise<T>`; `migrar(db: Banco, ate?: string)`
- [x] Testes: dentro de `db.turma(A)` só aparecem linhas de A em `turmas, pessoas, boloes, participacoes, jogos, arquivos, historico, convites`; inserir com `turma_id` de B falha; `usuarios` e `sessoes` são negadas; `historico` não aceita UPDATE nem DELETE; bolão de A não aceita pessoa de B nem em modo sistema; migração 001 com dados → 002 preserva contagens e tokens e cria um administrador por turma, reaproveitando o contato de mesmo e-mail
- [x] Ver falhar, implementar, ver passar, commit

### Tarefa 2: acesso central e rotas migradas
**Arquivos:** criar `server/acesso.ts`; renomear `server/rotas-grupos.ts` → `server/rotas-turmas.ts`; alterar `server/app.ts`, `server/auth.ts`, `server/boloes.ts`, `server/rotas-boloes.ts`, `server/rotas-publicas.ts`, `tests/api.test.ts`
**Produz:** `acessar(db, usuarioId, alvo: { turma | bolao | pessoa | participacao | jogo | arquivo: string }): Promise<Acesso>`, com `Acesso = { turmaId; papel: 'admin' | 'membro'; pessoaId; admin: boolean; gere: boolean }`; `exigirGestao(a)`, `exigirAdmin(a)`; `app.rotas: string[]`
- [x] Teste: toda rota de `app.rotas` está classificada como livre, conta ou turma; as de turma respondem 404 para conta de fora; rota sem classificação falha
- [x] Testes: membro cria bolão e gere o seu; recebe 403 no de outro; não vê telefone, e-mail nem observação na turma; vê a agenda com link `/p/` próprio ou `/b/`
- [x] Testes atuais de bolões passam com as rotas `/api/turmas`; commit

### Tarefa 3: contas, convites e papéis
**Arquivos:** criar `server/rotas-convites.ts`; alterar `server/auth.ts`, `server/rotas-turmas.ts`, `tests/contas.test.ts`
**Produz:** `POST /api/turmas/:id/convites {pessoaId?}` → `{id, token, expiraEm}`; `DELETE /api/convites/:id`; `GET /api/publico/convite/:token`; `POST /api/publico/convite/:token/conta {nome,email,senha}`; `POST /api/convites/:token/aceitar`; `PUT /api/pessoas/:id/papel {papel}`; `POST /api/pessoas/:id/desvincular`; `GET /api/contas`, `POST /api/contas/:id/link-senha`, `POST /api/publico/senha {token, nova}` (24 h, uma vez, derruba sessões); `POST /api/organizador` (só público)
- [x] Testes dos pontos de atenção, de convite vencido, cancelado e reutilizado, dos limites 5 e 50, e de quem pode criar turma em cada modo; commit

### Tarefa 4: Pix por bolão
**Arquivos:** `server/rotas-boloes.ts`, `server/boloes.ts`, `src/paginas/FormBolao.tsx`
- [x] Teste: chave própria substitui a da turma na página pessoal, não aparece no link geral, e a troca entra no histórico sem mostrar a chave; commit

### Tarefa 5: interface BORA
**Arquivos:** criar `src/paginas/{Inicio,Boloes,Turma,Convite,NovaSenha}.tsx`; remover `Painel.tsx`, `Grupo.tsx`; alterar `Area.tsx`, `main.tsx`, `ui/marca.tsx`, `index.html`, `public/icone.svg`
- [x] Navegação: Início (agenda, "precisa de você", turmas), Bolões (lista e resultados), Conta. Botão "Bora marcar"
- [x] Turma: abas Eventos, Pessoas (papel, convite, remover), Dados e Pix. Membro vê só o que pode
- [x] Conferir no navegador, em 1280 e 390 px: convite → conta → evento → link pessoal; commit

### Tarefa 6: nome e instalação
**Arquivos:** `package.json`, `compose.yaml`, `.env.example`, `README.md`, `server/index.ts`, `scripts/demo.ts`
- [x] `MODO` no compose; `BANCO_NOME` e `BANCO_USUARIO` com padrão `bora`, e instrução para instalação antiga manter `cota_certa`
- [x] Demonstração com dono e uma segunda conta; build, testes e commit

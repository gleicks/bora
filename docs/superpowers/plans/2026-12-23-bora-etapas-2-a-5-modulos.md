# BORA etapas 2 a 5: Churrasco, Almoço, Amigo secreto, Aniversário e RPG

> **Para quem executa:** use superpowers:executing-plans, tarefa por tarefa. Os passos usam `- [ ]`.

**Objetivo:** entregar os cinco módulos restantes sobre uma base comum de evento, presença, itens e dinheiro.

**Arquitetura:** uma tabela `eventos` com o campo `modulo` atende todos os módulos. Quem participa vira um `convidado` com link pessoal `/v/`. `pagamentos` serve tanto ao acerto de contas quanto à vaquinha. As regras puras ficam em `shared/`. Bolões continua com as tabelas dele, e a agenda junta os dois.

**Projeto:** `docs/superpowers/specs/2026-12-23-bora-design.md`. Nenhuma dependência nova.

## Regras gerais
- Tudo em centavos inteiros. A sobra da divisão aparece na tela.
- Toda tabela nova tem `turma_id`, ligação composta e regra de linha. Toda rota nova entra no teste de isolamento.
- `MODULOS` desliga módulos, inclusive rotas e links. No público, Bolões começa desligado. `MODO=publico` continua recusado: esta entrega não abre o público.
- Horário de Brasília, sem horário de verão.

## Decisões
- **Vaquinha** é um evento à parte, sem link geral, sempre com Pix próprio (o Pix da turma pode ser do aniversariante). Para ele, responde 404, mesmo que administre a turma.
- **Restrição alimentar:** só a própria pessoa preenche, com consentimento. Só o organizador do evento vê de quem é; nem outro administrador vê.
- **Amigo secreto:** entra no sorteio quem respondeu "vou". Pares cifrados com AES-256-GCM. Quem tem conta vê com a sessão; quem não tem cria um PIN. Só um novo sorteio apaga o PIN.
- **RPG:** cada sessão é um evento. `previsto_em` guarda o horário original, para uma sessão mudada não ser recriada. O jogador tem um link por campanha, `/m/`.
- **Acerto:** o menor número de transferências é exato até 16 pessoas com saldo; acima disso, é uma aproximação.
- **Calculadora:** 400 g de carne, 1,2 L de cerveja, 500 ml de refrigerante, 1 L de água e 1,5 kg de gelo por pessoa; 1 kg de carvão por kg de carne ([Calcula Centro](https://calculacentro.com/blog/calcular-churrasco-quantidades)). Criança conta metade da carne.

## Pontos de atenção
- Sorteio impossível: avisa antes, com os nomes, e não grava nada.
- Alguém sai depois do sorteio: refaz para todos; se ficar impossível, desfaz e avisa.
- Dois convidados assumem o mesmo item ao mesmo tempo: só um consegue.
- Contas fechadas: presença e despesas travam; não reabre se alguém já pagou.
- Excluir contato que está em um evento: recusa com aviso, não erro do servidor.

## Padrão das telas
Referências: `Bolao.tsx`, `FormBolao.tsx` e `Publica.tsx`. Faixa na cor do módulo, `Papel`, `Abas`, `Campo`, `Dialogo`, `useAcao`, `useConfirmar`, linhas com `divide-y divide-linha`, um `botao-principal` por região.

### Tarefa 1: regras puras
**Arquivos:** `shared/{modulos,contas,churrasco,sorteio,sessoes}.ts`, `tests/modulos.test.ts`
- [x] Testes de rateio, transferências, calculadora, sorteio (inclusive impossível) e datas mensais

### Tarefa 2: banco e servidor
**Arquivos:** `server/migrations/003_eventos.sql`, `server/{eventos,campanhas,sorteio}.ts`, `server/rotas-{eventos,campanhas,convidados}.ts`; alterar `acesso, app, auth, index, rotas-turmas, rotas-publicas`
- [x] Testes em `tests/eventos.test.ts` para cada decisão e ponto de atenção acima
- [x] Rotas novas em `tests/contas.test.ts`; tabelas novas em `tests/isolamento.test.ts`

### Tarefa 3: telas
**Arquivos:** `src/ui/evento.tsx`, `src/paginas/{NovoEvento,FormEvento,Evento,PaginaEvento,Campanha,PaginaJogador}.tsx`; alterar `main, Inicio, Boloes, Turma, Area`
- [x] Conferir cada módulo no navegador, em 1280 e 390 px

### Tarefa 4: demonstração e instalação
- [x] `scripts/demo.ts`, `README.md`, `compose.yaml`, `.env.example`; build e todos os testes

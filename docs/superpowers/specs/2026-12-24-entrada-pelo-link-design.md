# Entrar no evento pelo link (0.4.0)

Aprovado em 24/12/2026, com o adendo de que o mesmo link serve para membros e para quem é de fora, e de que a pessoa pode pedir para entrar na turma depois do cadastro.

## Por quê

Quem organiza precisava incluir pessoa por pessoa, e quem era de fora virava contato da turma antes de participar. O link geral só servia para acompanhar.

## Como fica

- **Um link só**, o geral do evento. Membro com a conta aberta entra com um toque. Quem é de fora informa nome e WhatsApp, sem senha, e cai na página pessoal.
- **Compartilhar** libera a entrada de quem é de fora na primeira vez e mostra o link com a mensagem pronta. Dá para parar de aceitar sem fechar o link. O que já existia continua fechado até ser compartilhado.
- **Entrada direta**, sem aprovação. No bolão só valem as cotas com pagamento confirmado.
- **Quem é de fora fica só naquele evento**: não vê agenda nem contatos, não entra no "incluir todos" e não aparece na lista para os membros. Quem organiza vê "Entrou pelo link" e um aviso se o WhatsApp for o de outra pessoa da turma.
- **Mudar de ideia**: no bolão, antes de enviar o comprovante e dentro do prazo, a pessoa troca as cotas (1 a 20) ou sai.
- **Até quando**: bolão, até o prazo de pagamento; eventos, até o prazo de resposta ou o começo, e antes do sorteio e do fechamento das contas; jogos, enquanto o grupo estiver ativo.
- **Fora disso**: vaquinha, que é surpresa e não tem link geral.
- **Entrar na turma**: na página pessoal, quem veio pelo link pode pedir. Precisa de uma conta (nova ou existente), e **quem administra aprova com um toque**. A aprovação liga a conta ao cadastro que já existe, então o histórico continua.

## Caminhos considerados

1. **Participante continua sendo uma linha em `pessoas`, marcada `pelo_link` e inativa (escolhido).** Pagamento, sorteio, rateio e páginas pessoais seguem iguais.
2. Tabela à parte para gente de fora: duplicaria todas as contas e telas.
3. Transformar o link em convite da turma: abriria a agenda e os nomes a quem recebesse o link repassado.

Entrar na turma direto, sem aprovação, foi descartado pelo mesmo motivo do item 3.

## Decisões de construção

- `aceita_de_fora` nulo quer dizer "ainda não decidiu": Compartilhar liga só nesse caso, e não desfaz quem desligou.
- O grupo de jogo ganha um link próprio (`campanhas.token`), porque as datas são recriadas quando a regra muda.
- WhatsApp igual ao de um contato nunca liga os cadastros sozinho: só avisa quem organiza.
- Até 200 pessoas de fora por evento e 20 tentativas a cada 10 minutos por endereço.
- Cadastro de fora sem nenhum evento é apagado sozinho.

## Plano

1. `server/migrations/006_entrada_pelo_link.sql`, `server/entrada.ts`, `server/rotas-entrada.ts` e testes em `tests/entrada-link.test.ts`.
2. Visões e listas: `entrada` nos links gerais, `podeMudar` no bolão, marca de quem veio pelo link, pedidos na turma.
3. Telas: `src/ui/entrada.tsx` com Compartilhar, Participar e Pedir para entrar na turma, usadas em Publica, PaginaEvento, PaginaJogador, Bolao, Evento, Campanha, Turma e nas listas.
4. Demonstração, README, CHANGELOG e versão 0.4.0. Conferência com `npm test`, `npm run build` e navegador, no computador e no celular.

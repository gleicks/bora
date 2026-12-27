# Alterar cotas e valores

**Para quê:** quem administra a turma ou organiza o evento corrige o que está errado, ou tira cotas de alguém, sem desfazer o pagamento.

## Regras

- **Quem organiza muda, vale na hora.** O valor sai do total no mesmo instante, sem pendência. O pagamento continua como estava.
- **A própria pessoa tira cota já paga.** O pagamento continua aprovado, e nasce uma devolução. O valor fica no total, marcado como "a devolver", até quem organiza marcar que devolveu.
- Bolão: só com ele aberto. Quem organiza, até o horário do sorteio. A pessoa, até o prazo de pagamento, e fica com pelo menos uma cota.
- Gastos (churrasco, almoço, festa, jogos e compras da vaquinha): quem organiza edita nome e valor com as contas abertas.
- Jogos: quem organiza diz quantas cotas cada um tem no racha, de 1 a 20, com as contas abertas. Não muda vaga, time nem presença.
- Contas fechadas e vaquinha: quem organiza muda o valor de um pagamento, mesmo aprovado. A parte dos outros não muda.
- Nos eventos, a pessoa só tira cotas a mais que pediu e foram aprovadas. A parte dela no acerto não é opcional.
- Tudo vai para o histórico, e a pessoa é avisada. Na vaquinha, o histórico não diz valores.

**Fora:** mudar o preço da cota do bolão depois de pagamentos; sair do bolão depois de pagar.

## Abordagens

1. **Tabela de devoluções (escolhida):** a pendência tem valor próprio e não depende do histórico.
2. Guardar um saldo na participação: perde quando e quanto foi devolvido.
3. Voltar o pagamento para pendente: contraria a regra pedida.

## Por dentro

Um pedido de cotas aprovado que uma alteração posterior engloba passa a `ajustado`: não pode mais ser desfeito, porque isso descontaria duas vezes, e não prende o pagamento.

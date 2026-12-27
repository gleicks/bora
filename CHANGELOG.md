# Histórico de versões

A regra para mudar o número está no [README](README.md#versões). Enquanto for 0.x, o BORA está em desenvolvimento.

## 0.8.0 (27/12/2026)

- **Excluir do bolão**: quem organiza exclui também quem já pagou, até o sorteio. Os valores da pessoa saem do total na hora, e o histórico guarda quanto era.
- **Vaquinha**: tirar alguém da lista tira também a contribuição.

## 0.7.0 (27/12/2026)

- **Alterar cotas**: quem organiza muda as cotas do bolão de quem já pagou, sem desfazer o pagamento. O valor sai do total na hora.
- **Tirar cotas**: quem já pagou tira cotas na própria página. O valor aparece como **a devolver** até quem organiza marcar que devolveu.
- **Editar gastos**: nome e valor mudam sem apagar e registrar de novo.
- **Cotas no racha**: nos jogos, cada pessoa pode ter mais de uma parte na divisão.
- **Alterar valor**: nas contas fechadas e na vaquinha, quem organiza corrige o valor de um pagamento, mesmo aprovado.
- Tudo fica no histórico, e a pessoa recebe um aviso.
- Antes de atualizar, faça um backup.

## 0.6.0 (26/12/2026)

- **Adicionar cotas**: quem já teve o pagamento aprovado pede mais cotas na própria página, paga o novo valor e manda outro comprovante junto. Vale para bolões, para a divisão dos gastos e, com valor livre, para a vaquinha.
- Cada pedido espera a aprovação de quem organiza, que também pode recusar com um motivo ou desfazer. Até lá, nada muda no que já foi pago.
- O bolão só fecha depois que todos os pedidos tiverem resposta, e o histórico marca as que vierem depois do sorteio.
- **O que falta pagar** mostra também as cotas pedidas que ainda estão sem comprovante.
- Antes de atualizar, faça um backup.

## 0.5.0 (24/12/2026)

- **Aprovar sem comprovante**: quem organiza aprova com um toque quem pagou e mandou o comprovante só pelo WhatsApp. Vale para bolões, para a divisão dos gastos e para a vaquinha. O histórico diz que não havia comprovante no BORA, e dá para desfazer.
- **Avisos**: quem tem conta fica sabendo de convite, mudança de data, prazo, véspera, pagamento e resultado, na página **Avisos** e, se quiser, na tela do celular ou do computador.
- **Enquete de data**: a turma vota antes de marcar, por um link que serve também para quem não tem conta.
- **O que falta pagar**: tudo o que a pessoa deve, de todas as turmas, em uma página.
- **Bolões**: o resultado chega sozinho. Dá para repetir um bolão, conferir um jogo avulso e ver quanto você pagou e recebeu em cada ano. O atalho da Mega da Virada não depende mais de data escrita no programa.
- **Churrasco**: a lista de compras vira itens para cada um levar, e os preços mostram quanto vai custar por adulto.
- **Almoço**: avisa o que falta no cardápio, mostra o que cada prato contém e de quem é a vez de receber em casa.
- **Amigo secreto**: recados sem nome, grupos que não se tiram e pares diferentes dos da última vez.
- **Aniversário**: um presente pode ser dividido entre várias pessoas. A vaquinha ganhou cartão com as mensagens da turma, compras com foto e quanto sobrou.
- **Games**: vagas com fila de espera, divisão da quadra ou da pizza, sorteio de times, placar e classificação.
- **Gastos**: cada um pode levar a foto da nota.
- **Android**: recebe o comprovante pelo **Compartilhar** do banco, avisa na tela sem passar pelo Google e mostra o próximo evento na tela inicial.
- **Conta**: baixar os próprios dados e apagar a conta. O dono do servidor pode bloquear alguém sem apagar nada.
- Segurança: dez senhas erradas travam novas tentativas naquela conta por 15 minutos, sem prender o navegador em que a pessoa já entrou.
- Segurança: ligar a conta Google pede a senha, e as senhas passam a ser guardadas com mais proteção no próximo acesso de cada um.
- Segurança: o aniversariante que administra a turma não descobre mais a vaquinha pelas mensagens de recusa.
- Segurança: a conta criada por um convite não herda mais a entrada que outra pessoa pediu com o mesmo e-mail.
- Segurança: trocar a senha também cancela o link de senha que estava em aberto.
- Segurança: um `PROXIES` errado impede o servidor de ligar, em vez de juntar todo mundo em um só limite de tentativas.
- Corrigido: no amigo secreto com muitas restrições, quase sempre quem você tirou também tirava você.
- Corrigido: se o banco caísse no meio de um pedido, o servidor inteiro desligava. Agora só aquele pedido falha.
- Corrigido: um jogo encerrado e reaberto volta com as datas e as respostas que tinha, e a data com local próprio não some quando a regra muda.
- Corrigido: a tela podia voltar para a resposta anterior logo depois de uma mudança, com a internet lenta.
- Corrigido: trocar o aniversariante apagava o nome e a data já digitados.
- Corrigido: dois eventos do mesmo dia podiam dizer que faltava um número diferente de dias.
- Criar eventos, bolões e jogos com muita gente faz bem menos idas ao banco, e sortear entre 200 pessoas caiu de 270 ms para 1 ms.
- Corrigido: as instruções para restaurar um backup falhavam sobre um banco de versão mais nova. As do README agora valem para qualquer caso.
- Antes de atualizar, faça um backup. Para voltar à 0.4.0, será preciso restaurar essa cópia.

## 0.4.0 (24/12/2026)

- **Entrar pelo link**: o botão **Compartilhar** do bolão, do evento e do jogo gera um link só para todos. Quem é da turma entra com um toque. Quem é de fora informa nome e WhatsApp e participa só daquele evento.
- Quem entrou pelo link pode **pedir para fazer parte da turma**, e quem administra aprova na página da turma.
- No bolão, cada pessoa escolhe as próprias cotas e pode mudar ou sair antes de enviar o comprovante.
- A agenda mostra **Toque para participar** no que ainda aceita gente.
- Jogos ganharam um link geral próprio, que continua valendo quando as datas mudam.
- Mudou: um bolão novo começa vazio, para cada um entrar se quiser. A opção de incluir a turma toda continua lá, desmarcada.

## 0.3.0 (24/12/2026)

- **Aplicativo para Android**, em `android/`: escolhe o servidor, tira foto do comprovante, guarda PDF, põe o evento na agenda do celular e traz uma demonstração que funciona sem internet.
- Telas refeitas para o celular primeiro: barra embaixo com Início, Turmas e Conta, cabeçalho de uma linha, listas mais curtas e janelas que sobem de baixo.
- Botões e links maiores para o dedo, e nada sobra para o lado a partir de 320 px.

## 0.2.0 (23/12/2026)

- Demonstração sem servidor, para a landing page (`npm run demo:site`).
- Código aberto sob a licença MIT, com créditos, guia de contribuição e aviso de segurança.
- Testes, montagem e instalação com PostgreSQL conferidos pelo GitHub em cada mudança.

## 0.1.0 (23/12/2026)

- **Games** no lugar de RPG: tabuleiro, cartas, futebol, futsal, vôlei, basquete, videogame e outros. As campanhas de RPG continuam.
- Verificação em duas etapas, opcional, com códigos de reserva.
- Página própria de erro, com registro para copiar, e página 404 que responde 404.
- Segunda fonte de resultados quando a Caixa demora ou cai.
- Corrigido: o limite de tentativas de senha podia ser contornado mudando a escrita do endereço.
- O primeiro carregamento baixa bem menos: cada tela só vem quando é aberta.

## 0.0.2 (23/12/2026)

- Módulos Churrasco, Almoço, Amigo secreto, Aniversário e RPG.
- Turmas, convites, papéis e separação dos dados por turma.
- Pedido de conta com aprovação do dono e entrada com o Google.

Antes disso, o projeto se chamava Cota Certa e só organizava bolões.

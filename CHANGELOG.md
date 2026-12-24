# Histórico de versões

A regra para mudar o número está no [README](README.md#versões). Enquanto for 0.x, o BORA está em desenvolvimento.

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

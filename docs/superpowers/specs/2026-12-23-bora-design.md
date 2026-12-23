# BORA: projeto

Situação: **aprovado em 23/12/2026**. A chave Pix de doação será informada depois.

Marcação usada: **[Decidido]** veio do dono do projeto. **[Proposta]** é escolha de quem escreveu, aberta a correção.

## 1. Para que serve

Ajudar amigos e famílias a organizar os eventos do ano em um lugar só: quem vai, quem leva o quê, quem pagou e quando é o próximo. O Cota Certa vira o módulo Bolões, sem perder nada.

**Metas**
- Marcar um evento e mandar o convite em poucos minutos, pelo celular.
- Participar sem criar senha.
- Usar a mesma turma em todos os módulos.

**Fora do escopo**
- Movimentar dinheiro. O Pix vai direto entre as pessoas.
- Fazer apostas, vender cotas ou reunir desconhecidos em bolões.
- Bate-papo, aplicativo de loja e disparo automático de WhatsApp.
- Mesa virtual de RPG, ficha de personagem e rolagem de dados.

**O que seria um fracasso**
- Dados de uma turma aparecerem para outra.
- O organizador descobrir quem tirou quem no amigo secreto.
- A avó precisar de ajuda para confirmar presença.

## 2. Duas instalações, um código **[Decidido]**

| | BORA-PRIVADO | BORA-PÚBLICO |
| --- | --- | --- |
| Configuração | `MODO=privado` | `MODO=publico` |
| Criar conta | Com convite, ou pela tela de entrada com aprovação do dono | Livre, com e-mail confirmado |
| Criar turma | **Só o dono do servidor** | Quem tem cadastro de organizador |
| Virar organizador | Não existe | Qualquer conta, quando quiser |
| Página inicial sem login | Tela de entrada | Apresentação, regras e doação |
| E-mail (SMTP) | Opcional | Obrigatório |

Cada instalação tem banco, senhas, rede, volume, domínio e backup próprios. Nada é compartilhado. Sem `MODO` definido, vale `privado`, que é o mais fechado.

### Alternativas descartadas
- **Dois projetos:** toda correção teria de ser feita duas vezes.
- **Uma instalação para tudo:** misturaria os dados dos amigos com os de desconhecidos.

## 3. Pessoas e permissões

- **Dono do servidor:** a primeira conta. No privado, é a única que cria turmas **[Decidido]**.
- **Organizador:** conta que pode criar turmas, no público **[Decidido]**.
- **Convidado:** entra em uma turma por convite. No público, pode se inscrever como organizador e criar a própria turma, sem sair das outras **[Decidido]**.

Dentro da turma:

| Ação | Administrador | Membro com conta | Pessoa sem conta |
| --- | --- | --- | --- |
| Ver a agenda da turma | Sim | Sim | Só eventos do link dela |
| Responder, pagar, enviar comprovante | Sim | Sim | Sim, pelo link pessoal |
| Criar evento | Sim | Sim | Não |
| Gerir evento | Todos | Os que criou | Não |
| Convidar e remover pessoas | Sim | Não | Não |
| Ver telefones e e-mails | Sim | Só nos eventos que organiza | Não |
| Excluir a turma | Só quem criou | Não | Não |

Regras **[Proposta]**
- Quem cria a turma é administrador e pode nomear outros. Sempre resta ao menos um.
- O convite é um link com validade de 7 dias, que pode ser cancelado. Pode ser geral ou para uma pessoa já cadastrada, mantendo o histórico dela.
- Quem recebe um convite geral aparece para o administrador, que pode remover.

## 4. Separação dos dados (tenant)

Cada turma é um tenant. Três barreiras, para que uma falha sozinha não exponha dados **[Proposta]**:

1. **Permissão no servidor:** toda rota passa por uma única verificação de conta, turma e papel.
2. **Banco:** toda tabela de turma tem `turma_id` obrigatório, e as ligações incluem a turma. Um evento não consegue apontar para pessoa de outra turma.
3. **Regra de linha do PostgreSQL (RLS):** a aplicação usa um usuário sem privilégio de administrador e declara a turma em cada transação. Uma consulta que esqueça o filtro volta vazia.

A busca por link pessoal, por convite e pela lista "minhas turmas" passa por funções próprias, que devolvem só a turma correspondente.

Um teste automático percorre **todas** as rotas com a conta de outra turma e exige recusa. Rota nova sem esse teste quebra a verificação.

Alternativas: só filtrar nas consultas é mais simples, mas um esquecimento vaza dados. Um banco por turma isola mais, mas complica migração e backup sem necessidade neste tamanho.

## 5. Base comum

**Evento:** título, tipo, data e hora, local com link de mapa, recado, organizador, situação (marcado, encerrado, cancelado) e histórico.

**Presença:** vou, talvez ou não vou, com acompanhantes adultos e crianças (só a quantidade) e prazo opcional para responder.

**Dinheiro:** despesas com quem pagou, divisão, Pix de quem recebe, comprovante e confirmação. Reaproveita o que existe nos bolões. Contas em centavos inteiros, e a sobra da divisão sempre aparece.

**Avisos:** mensagens prontas para abrir no WhatsApp e lembretes na tela inicial. No público, e-mail só para conta e senha.

**Início:** agenda única de todas as turmas.

```
BORA                         [ Bora marcar ]
Esta semana
  SÁB 09  Churrasco do Léo     12 vão, 3 não responderam
  DOM 10  RPG: Mina Perdida    Falta 1 confirmar
Este mês
  QUI 21  Aniversário da Bia   Vaquinha: R$ 180 de R$ 300
Precisa de você
  Confira 2 comprovantes       Mega da Virada
```

**Visual:** continua o atual. Cada módulo tem uma cor e um símbolo; dentro de Bolões, valem as cores das loterias.

## 6. Módulos

### Bolões
Tudo o que existe hoje, incluindo resultados e regras de transparência. Links `/b/` e `/p/` já enviados continuam funcionando. O bolão passa a aparecer na agenda. A configuração `MODULOS` permite desligar qualquer módulo em uma instalação.

### Churrasco
- Calculadora de carne, carvão, gelo e bebidas a partir de quem confirmou, separando adultos, crianças, quem não come carne e quem não bebe álcool. O resultado é estimativa, com quantidades por pessoa editáveis.
- Lista "quem leva o quê", em que a pessoa assume um item pelo link.
- Rateio: criança paga inteiro, metade ou nada. O sistema mostra o menor número de transferências para acertar tudo.

### Almoço
O mesmo motor do Churrasco, com cardápio no lugar da calculadora: prato principal, acompanhamentos, sobremesa e bebidas, cada um com responsável. Restrições alimentares são opcionais, e só o organizador do evento vê de quem são. Os demais veem apenas a quantidade.

### Amigo secreto
- Faixa de preço, data da troca, lista de desejos e restrições ("Ana não tira Beto").
- O sorteio avisa se as restrições o tornarem impossível, antes de sortear.
- Ninguém tira a si mesmo. Se alguém sair, o sorteio é refeito e todos são avisados.
- **O organizador não vê os pares.** Como ele tem acesso aos links pessoais, só o link não basta: quem não tem conta cria um PIN na primeira abertura. Se o link já tiver sido aberto por outro, a pessoa percebe e pede novo sorteio.
- Limite honesto: quem administra o servidor tem acesso ao banco. Os pares ficam cifrados, para não aparecerem por acidente, mas isso não impede um administrador determinado. As regras do site dirão isso.

### Aniversário
- Dia e mês por pessoa; o ano é opcional. Lembrete na tela inicial 30 e 7 dias antes.
- Festa com presença, itens e rateio da base comum.
- Lista de presentes em que cada um reserva um item. O aniversariante não vê quem reservou.
- Vaquinha escondida: não aparece para o aniversariante em nenhuma tela, link, agenda ou histórico, e não tem link geral.

### RPG
- Campanha com nome, sistema, mestre, jogadores, local ou link da chamada.
- Sessões semanais, quinzenais, mensais (como "primeiro sábado") ou avulsas. As próximas 8 ficam criadas.
- Mudar ou cancelar uma sessão não afeta as outras.
- Presença por sessão, com mínimo de jogadores e aviso quando não for atingido.
- Resumo da sessão escrito pelo mestre, e nome do personagem de cada jogador.

## 7. BORA-PÚBLICO: regras, dados e doação

> **Mudança de rumo em 23/12/2026 [Decidido]:** não haverá site público hospedado. O foco é o privado. Depois, uma landing page apresenta o projeto com uma demonstração, e o código fica no GitHub para cada um instalar no próprio servidor. Esta seção e a etapa 6 ficam suspensas, só como referência.

**[Decidido]** O site deixa claro que guarda dados, que é gratuito e sem fins lucrativos, e mostra uma chave Pix para quem quiser doar um café.

Texto proposto para o rodapé e a página de regras:

> O BORA é um projeto pessoal, gratuito e sem fins lucrativos. Para funcionar, ele guarda os dados que você e sua turma cadastram, como nomes, contatos, eventos e comprovantes. Eles servem só para organizar os eventos: não vendemos dados nem mostramos anúncios. Você pode baixar ou excluir os seus quando quiser.

> Gostou? Você pode pagar um café por Pix. A doação é voluntária e não libera nenhuma função.

- Aviso visível **antes** do cadastro e aceite registrado com data e versão do texto.
- A chave Pix fica na configuração `DOACAO_PIX`, fora do código, e só aparece no público. Recomendação: usar chave **aleatória**, para não expor CPF, telefone ou e-mail.
- Baixar os próprios dados, excluir a conta e excluir a turma. Ao excluir a conta, o nome vira "Pessoa removida" nos registros que outros ainda usam.
- Quem não tem conta pode pedir remoção por um contato na página.
- Comprovantes apagados 12 meses após o fim do evento, no público.
- Limites iniciais: 5 turmas por conta e 50 pessoas por turma **[Decidido]**, 200 MB por turma, com proteção contra cadastro em massa.
- Página para denunciar abuso, e ferramenta do dono para suspender contas sem ler o conteúdo das turmas.

**Revisão jurídica antes de abrir.** Termos e privacidade serão modelos, não parecer jurídico. Pontos a revisar: LGPD, dados de menores, restrições alimentares (podem revelar saúde ou religião) e Bolões em um site aberto. Até lá, sugiro o público com o módulo Bolões **desligado**.

### Cuidados para o site público **[Proposta]**

- Bolões fica desligado no público, incluindo rotas e links.
- Restrição alimentar é tratada como dado sensível: só a própria pessoa preenche, com consentimento separado.
- Conta no público só para maiores de 18. Crianças aparecem apenas como quantidade.
- Quem foi cadastrado por outra pessoa vê o aviso de privacidade na primeira abertura do link.
- Sem bate-papo, perfil público nem busca de pessoas.
- Hospedagem de preferência no Brasil ou no Espaço Econômico Europeu.

## 8. Dados existentes e nome

- Migração automática: grupo vira turma, organizador vira administrador, bolão ganha seu evento. Testada com cópia dos dados e com backup antes.
- O nome interno do banco de uma instalação existente não muda. Instalações novas usam `bora`.
- Repositório já renomeado para `gleicks/bora`. A pasta local muda por último.
- Antes de abrir o código: escolher a licença, revisar o histórico e escrever o guia de instalação.

## 9. Etapas

Cada etapa tem plano próprio, testes e uma versão para experimentar antes da próxima.

1. **Base:** nome BORA, contas, turmas, convites, separação de dados, agenda, Bolões migrado.
2. **Churrasco e Almoço**
3. **Amigo secreto**
4. **Aniversário**
5. **RPG**
6. **Abertura do público:** e-mail, regras, exclusão de dados, limites, doação, licença.

O privado pode ir ao ar ao fim da etapa 1 e receber as demais. O público só abre depois da 6.

## 10. Como saber que deu certo

- Turma criada, pessoas convidadas e primeiro evento marcado em menos de 5 minutos.
- Pessoa sem conta confirma presença em até 2 toques depois de abrir o link.
- Nenhuma rota devolve dados de outra turma, provado por teste.
- Todos os testes atuais dos bolões continuam passando.

## 11. Revisão de segurança e uso (23/12/2026)

- Todo link secreto pode ser trocado por quem gere. A troca aparece no histórico, sem o link.
- O login é conferido antes de ler o corpo do pedido.
- Restrição alimentar nunca volta pela página pessoal.
- Retirar alguém da turma cancela os convites gerais e bloqueia o par dela no amigo secreto até um novo sorteio.
- Depois que o evento começa, só quem organiza muda a presença.
- Evento cancelado pode ser reaberto; sessão de RPG cancelada, não.

## 12. Fica com quem constrói

Nomes de tabelas e rotas, algoritmo do sorteio, valores padrão da calculadora (com a fonte indicada), textos menores e cores dos módulos, dentro do visual atual.

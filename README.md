# BORA

[![Testes](https://github.com/gleicks/bora/actions/workflows/testes.yml/badge.svg)](https://github.com/gleicks/bora/actions/workflows/testes.yml)

Sistema para amigos e famílias organizarem os eventos do ano. Quem é convidado responde, vota na data, paga e envia o comprovante por um link, sem criar conta. Você instala no seu servidor, e só entra quem for convidado ou aprovado. Tem seis módulos: **Bolões**, **Churrasco**, **Almoço**, **Amigo secreto**, **Aniversário** (festa e vaquinha surpresa) e **Games** (RPG, tabuleiro, cartas, futebol, futsal, vôlei e outros). As decisões estão no [projeto](docs/superpowers/specs/2026-12-23-bora-design.md).

![Página de uma turma, com os próximos eventos e o que falta resolver](docs/turma.webp)

Está em desenvolvimento, e é um projeto pessoal e sem fins lucrativos. Para experimentar no computador, veja [Ver a demonstração](#ver-a-demonstração).

## Turmas e contas

Uma **turma** reúne pessoas e eventos. A mesma conta pode estar em várias.

| Quem | O que pode |
| --- | --- |
| Dono do servidor | Aprovar e bloquear contas, criar turmas e gerar link para quem esqueceu a senha |
| Administrador da turma | Convidar, ver contatos, cadastrar o Pix e gerir todos os eventos |
| Membro com conta | Ver a agenda, receber avisos, criar eventos e enquetes e gerir os que criou |
| Pessoa sem conta | Participar, pagar e enviar comprovante pelo link pessoal. Se entrou pelo link de um evento, só vê aquele evento |

O convite vale 7 dias e pode ser cancelado. O convite feito a partir de um contato vale uma vez e mantém o histórico da pessoa.

**Separação dos dados.** Toda rota de turma passa por `server/acesso.ts`, que confere a conta e o papel. Depois, a consulta roda em uma transação em que o próprio PostgreSQL esconde as outras turmas. `tests/contas.test.ts` tenta cada rota com uma conta de fora e falha se surgir uma rota sem classificação.

**Criar conta.** Há dois caminhos. Pelo **convite**, a conta entra direto na turma. Pela **tela de entrada**, ela espera o dono do servidor aprovar em **Conta**, e depois ainda precisa de um convite para ver uma turma.

**Pedir para entrar na turma.** Quem se cadastrou pelo link de um evento encontra essa opção na própria página. Usa a conta que já tem ou cria uma, e quem administra a turma aprova na página dela. A aprovação libera também a conta nova e mantém o que a pessoa já fez.

**Entrar com o Google.** É opcional. Quem já tem conta com senha entra com ela e, em **Conta**, repete a senha e toca em **Ligar conta Google**. Ter o mesmo e-mail não basta, para ninguém abrir a conta de outra pessoa.

**Verificação em duas etapas.** É opcional e se liga em **Conta**, com um aplicativo autenticador. A entrada passa a pedir o código também de quem usa o Google. São 10 códigos de reserva, e cada um vale uma vez. Cinco códigos errados travam as tentativas por 15 minutos. Para quem perdeu tudo, o dono do servidor desliga em **Conta**. Se foi o próprio dono, só pelo terminal:

```sh
docker exec bora-app-1 node server/desligar-duas-etapas.ts email@exemplo.com
```

**Senha errada.** Depois de dez erros, a conta recusa novas tentativas por 15 minutos. O navegador em que a pessoa já entrou tem contagem própria, então ninguém tranca outra pessoa errando a senha dela.

**Bloquear uma conta.** Em **Conta**, o dono do servidor fecha a entrada de alguém sem apagar nada. A pessoa sai de todos os aparelhos, e os links pessoais dela continuam abrindo, como os de quem não tem conta. Desbloquear devolve o acesso.

**Seus dados.** Em **Conta**, cada pessoa baixa um arquivo com o que é dela ou apaga a própria conta. O nome continua no histórico das turmas, mas telefone, e-mail, aniversário, restrição alimentar e lista de desejos somem. Quem administra uma turma sozinho precisa antes escolher outro administrador ou excluir a turma.

## Entrar pelo link do evento

Toque em **Compartilhar**, no bolão, no evento ou no jogo, e mande o link na conversa. O mesmo link serve para todos:

- **Quem é da turma e tem conta** entra com um toque, também pela agenda.
- **Quem é de fora** informa nome e WhatsApp, sem senha, e cai na página pessoal, com o Pix e o comprovante. Participa só daquele evento: não vê a agenda nem os contatos da turma, e não é incluído nos próximos.
- **Quem só quer acompanhar** não precisa preencher nada.

A entrada de quem é de fora é direta, sem aprovação, e só começa depois do primeiro **Compartilhar**. Desmarque **Aceitar quem não é da turma** para parar, sem tirar quem já entrou. Quem organiza vê **Entrou pelo link** ao lado do nome, e um aviso se o WhatsApp for o de outra pessoa da turma.

A entrada fecha com o prazo de pagamento, no bolão, ou com o prazo de resposta, o sorteio, as contas ou o começo, nos eventos. No bolão, antes de enviar o comprovante, a própria pessoa pode mudar as cotas, até 20, ou sair. A vaquinha não tem link geral, porque é surpresa.

## Escolher a data

Antes de marcar, a turma pode votar. Na página dela, toque em **Enquete de data**, proponha de 2 a 10 datas e mande o link na conversa. Cada um responde se pode, talvez ou não pode, mesmo sem conta. Ao encerrar com uma data, o BORA oferece criar o evento nela.

Quem tem conta na turma vê a enquete e recebe um aviso, então ela não serve para festa surpresa.

## Como funciona um evento

1. Toque em **Bora marcar**, escolha o tipo e preencha data e local. Você pode convidar a turma toda ou deixar cada um [entrar pelo link](#entrar-pelo-link-do-evento).
2. Cada pessoa tem um link próprio e responde se vai, sem conta e sem senha.
3. O que vem depois depende do tipo:

| Módulo | O que faz |
| --- | --- |
| Churrasco | Calcula as compras por quem confirmou e quanto deve custar por adulto, passa a lista para cada um escolher o que leva e divide os gastos |
| Almoço | Cardápio com responsáveis e aviso do que falta, o que cada prato contém, restrição alimentar com consentimento, rodízio de quem recebe em casa e divisão dos gastos |
| Amigo secreto | Sorteio com restrições e grupos que não se tiram, sem repetir os pares da última vez, faixa de preço, lista de desejos e recados sem nome |
| Aniversário | Lembrete da data, festa com lista de presentes, que várias pessoas podem dividir, e vaquinha surpresa com cartão da turma, compras e quanto sobrou |
| Games | Datas que se repetem, presença em cada uma, mínimo de jogadores, vagas com fila de espera, times, placar, divisão dos gastos e resumo do que aconteceu |

**Games.** O jogo se escolhe dentro do módulo. O RPG fala em campanha, sessão, mestre e personagem, e o mestre fica fora do mínimo de jogadores. Os outros falam em grupo, partida e organizador, que também joga. Para incluir um jogo, basta uma linha em `shared/jogos.ts` e o ícone em `src/ui/evento.tsx`.

**Divisão dos gastos.** Cada um registra o que pagou, com a foto da nota se quiser. Ao fechar as contas, o BORA calcula poucas transferências para acertar tudo e gera o Pix de cada uma. Reabrir só é possível enquanto ninguém pagou.

**O que fica escondido, e de quem:**

- **Pares do amigo secreto:** ficam cifrados no banco, e nenhuma tela os mostra a quem organiza. Quem tem conta precisa estar nela. Quem não tem cria um PIN na primeira vez. Se o organizador abrir o link antes, a pessoa encontra um PIN que não criou e percebe. Quem administra o servidor tem o banco e a chave, então conseguiria decifrar.
- **Recados do amigo secreto:** ficam cifrados como os pares, e só abrem depois da conta ou do PIN. Nenhuma tela diz quem escreveu, nem para quem organiza. Refazer o sorteio apaga as conversas.
- **Vaquinha:** não aparece para o aniversariante, mesmo que administre a turma. O link pessoal de outro convidado, aberto fora da conta dele, mostraria. O link do cartão é o único feito para ele abrir, e só traz as mensagens.
- **Reservas de presentes:** o aniversariante não vê. Se ele mesmo organiza a festa, tem os links de todos e poderia descobrir. A tela avisa.
- **Restrição alimentar:** só quem criou o almoço vê de quem é. Os outros veem a quantidade. O texto também não volta na página da própria pessoa, porque quem administra a turma tem o link dela.

| Link | Quem recebe | O que mostra |
| --- | --- | --- |
| `/e/...` | Todos | O evento, quem vai, itens, gastos e a entrada. A vaquinha não tem este link |
| `/v/...` | Uma pessoa | O mesmo, mais a resposta, o Pix e o que é só dela |
| `/m/...` | Um jogador | Todas as datas do jogo |
| `/q/...` | Todos | A enquete de data e os votos |
| `/c/...` | O aniversariante | O cartão com as mensagens da vaquinha |

**Para facilitar:** cada pessoa põe a data no próprio calendário, o convidado pode oferecer algo que não estava na lista, e **Repetir em outra data** cria um evento novo com as mesmas pessoas e itens. No celular, dá para usar o [aplicativo de Android](#aplicativo-de-android) ou a opção "Adicionar à tela inicial" do navegador.

## Aprovar um pagamento

O comprovante pode chegar pelo BORA ou só pelo WhatsApp. Nos dois casos, quem organiza confere a entrada na própria conta e toca em **Aprovar**, ao lado do nome. Vale para:

- **bolões**, na lista de participantes;
- **churrasco, almoço, festa e jogos**, no acerto da aba **Contas**, onde quem recebe também pode aprovar pelo próprio link;
- **vaquinha**, em **Contribuições**, onde dá para registrar o valor de quem pagou sem usar o link.

Quando não há comprovante no BORA, o histórico diz isso. Aprovou a pessoa errada? **Desfazer** volta atrás.

Quem tem conta vê tudo o que deve, de todas as turmas, em **Avisos**, no botão **O que falta pagar**.

## Alterar cotas e valores

Quem administra a turma ou organiza corrige sem desfazer o pagamento:

- **bolão**: toque no nome da pessoa e mude as cotas, mesmo de quem já pagou, até o sorteio. O valor sai do total, ou entra nele, na hora;
- **gastos**: o lápis ao lado de cada gasto muda o nome e o valor, enquanto as contas estão abertas;
- **jogos**: em Pessoas, toque no nome e diga quantas cotas ela tem no racha;
- **contas fechadas e vaquinha**: o lápis ao lado do pagamento muda só o valor daquela pessoa.

Para excluir alguém do bolão, mesmo quem já pagou, toque no nome e em **Excluir do bolão**. Os valores da pessoa saem do total na hora, e os comprovantes dela são apagados. Vale até o sorteio. Na vaquinha, **Tirar da lista** faz o mesmo com a contribuição.

Quem já pagou também pode tirar cotas na própria página. Aí o pagamento continua aprovado, e o valor fica no total, como **a devolver**, até quem organiza tocar em **Já devolvi**. No bolão, vale até o prazo de pagamento, e fica pelo menos uma cota. Nos eventos, só saem as cotas pedidas a mais.

## Pedir mais cotas

Quem já teve o pagamento aprovado pode entrar com mais. Na página pessoal, toca em **Adicionar cotas**, escolhe quantas, paga o novo valor pelo Pix e envia o pedido, com o comprovante junto ou depois.

O pedido só vale quando quem organiza toca em **Aprovar**. Até lá, a parte já paga não muda. Cada pedido tem valor e comprovante próprios, e aparece no alto da tela de quem organiza: em **Pessoas** no bolão, em **Contas** no evento e em **Contribuições** na vaquinha. **Recusar** pede um motivo, que a pessoa lê no link dela, e ela pode pedir de novo. **Desfazer** tira o que foi aprovado por engano.

- **Bolão:** dá para pedir até o prazo de pagamento, e o bolão só fecha depois que todos os pedidos tiverem resposta.
- **Churrasco, almoço, festa e jogos:** dá para pedir depois que as contas fecham. Uma cota é a parte de um adulto, o dinheiro vai para quem a pessoa já pagou, e a parte dos outros não muda.
- **Vaquinha:** o botão é **Contribuir com mais**, e cada um escolhe o valor.

## Avisos

Quem tem conta recebe avisos na página **Avisos**:

- convite, mudança de data, cancelamento e vaga que abriu na fila;
- véspera do evento, resposta que falta, prazo do bolão e acerto em aberto;
- comprovante para conferir, pedido de mais cotas, pagamento aprovado ou recusado, sorteio e resultado.

Para ver também na tela, com o BORA fechado, toque em **Ligar avisos** em cada navegador. No iPhone, antes, adicione o BORA à Tela de Início. No Android, há também o [aplicativo](#aplicativo-de-android). O serviço do navegador (Google, Mozilla, Apple ou Microsoft) recebe só um sinal vazio, e o texto vem do seu servidor, que precisa de saída para a internet.

Quem não tem conta continua na conversa: **Chamar** abre o WhatsApp com a mensagem pronta, e **Copiar resumo** gera o texto de quem vai e do que falta.

## Se um link ou uma conta cair em mãos erradas

- **Link:** use **Trocar link** na pessoa, no evento, no bolão ou no jogador. O anterior para de abrir na hora.
- **Aparelho perdido:** em **Conta**, use **Sair de todos os aparelhos** e troque a senha.
- **Pessoa retirada da turma:** os convites gerais abertos são cancelados. Os links pessoais que ela recebeu continuam abrindo até serem trocados.

## Como funciona um bolão

1. Quem administra cria a turma, cola a lista de pessoas e cadastra a chave Pix. Um bolão pode ter uma chave própria.
2. Abre um bolão com loteria, data, prazo e valor da cota.
3. Compartilha o link, e cada um [entra e escolhe as cotas](#entrar-pelo-link-do-evento). Quem organiza também pode incluir as pessoas.
4. Cada pessoa tem um link próprio, com o código Pix no valor certo e o envio do comprovante. Não precisa de senha.
5. O organizador [aprova os pagamentos](#aprovar-um-pagamento), registra os jogos e publica a foto do bilhete.
6. Ao fechar o bolão, jogos, cotas e pagamentos travam.
7. Depois do sorteio, o BORA busca o resultado sozinho, confere os acertos e avisa os participantes. Quem organiza informa o prêmio que recebeu, e ele se divide entre as cotas pagas.

A busca começa 20 minutos depois do horário do sorteio e se repete a cada 10, até a premiação sair. Ela só vale para bolão fechado e com o número do concurso, e só grava se o dia do concurso for o mesmo do bolão.

**Repetir bolão** cria outro da mesma loteria, com as mesmas pessoas e cotas e, se você quiser, os mesmos jogos. A página **Bolões** soma quanto você pagou e recebeu em cada ano.

A tela **Resultados** mostra o último concurso das nove loterias, com a premiação e a busca por concurso, e confere um jogo que não está em nenhum bolão.

| Link | Quem recebe | O que mostra |
| --- | --- | --- |
| `/b/...` | Todos | Jogos, bilhete, contas, quem pagou, histórico e a entrada |
| `/p/...` | Uma pessoa | O mesmo, mais o Pix e o comprovante dela |

Quem tem um link consegue abri-lo, então o link pessoal deve ir só para o dono. Telefones, sobrenomes, chave Pix e comprovantes não aparecem no link geral.

## Regras de transparência

- Toda alteração em cotas, pagamentos, jogos, datas e resultado entra em um histórico que todos veem.
- Bolão fechado só reabre antes do sorteio, com motivo registrado.
- Jogo ou foto incluídos depois do horário do sorteio ficam marcados e não podem ser removidos.
- Depois do sorteio, data, loteria, concurso, participantes e cotas não mudam mais. Quem organiza ainda pode aprovar um pagamento ou um [pedido de cotas](#pedir-mais-cotas) feito antes, e o histórico marca que foi depois.
- Bolão que já teve pagamento não pode ser excluído, só cancelado.
- Trocar a chave Pix da turma ou do bolão aparece no histórico, sem mostrar a chave.
- Só cotas pagas entram na divisão. Os centavos que não dividem por igual aparecem na tela.

O sistema não movimenta dinheiro nem faz apostas. O Pix cai direto na conta de quem organiza.

## De onde vêm os resultados

1. Portal de Loterias da Caixa, a fonte principal.
2. [Loterias API](https://github.com/guto-alves/loterias-api), comunitária e de código aberto, só quando a Caixa não responde.

Se a Caixa demorar ou estiver fora do ar, as consultas vão direto à segunda fonte por 2 minutos. O log avisa quando uma consulta começa a falhar e quando volta. Em dezembro de 2026, a consulta do Super Sete na Caixa responde erro para qualquer concurso, e quem atende é a segunda fonte.

As respostas ficam guardadas por 10 minutos, e a tela e o histórico dizem qual fonte foi usada. Se as duas falharem, o resultado pode ser digitado. Os trevos de cada loteria são desenhos próprios, em `src/ui/marca.tsx`, e não os logotipos oficiais da Caixa.

## Quando algo dá errado

A tela mostra o registro do erro, com um botão para copiar. Quem não é dono do servidor vê a hora, o pedido e um **código**. O dono vê também a mensagem e o ponto do programa, e acha em **Conta**, em **Erros do servidor**, o código que outra pessoa enviou. Os detalhes não aparecem para todos porque ajudariam quem quisesse atacar o servidor. A lista guarda os últimos 50 e se apaga ao reiniciar; o texto completo fica em `docker logs`.

Endereços que não existem respondem 404, com uma página própria. Uma tela nova precisa entrar em `shared/paginas.ts`, e um teste avisa se faltar.

## Ver a demonstração

Precisa só do Node.js 24 (ou 22.18 em diante). Usa dados fictícios em memória.

```sh
git clone https://github.com/gleicks/bora.git
cd bora
npm ci
npm run demo
```

O terminal mostra o endereço, as duas contas de demonstração e os links.

### A demonstração da landing page

`quembora.com.br/demo` usa as mesmas telas, mas sem servidor nem banco: as respostas ficam gravadas em um arquivo, e nada do que o visitante muda é salvo. O relógio dela fica parado no dia da gravação, para os eventos não vencerem.

```sh
npm run demo:site
```

O comando grava tudo em `../bora-site/public/demo`, então os dois repositórios precisam estar na mesma pasta. Rode a cada versão nova e publique o site de novo. Ele consulta os últimos resultados das loterias, e por isso precisa de internet.

## Instalar no servidor (Portainer e Nginx Proxy Manager)

1. Copie o projeto para o servidor e gere a imagem:

   ```sh
   docker build --tag bora:0.8.0 .
   ```

2. No Portainer, crie a stack `bora` com o `compose.yaml` e as variáveis de `.env.example`. A rede `proxy` precisa existir.
3. No Nginx Proxy Manager, encaminhe o domínio, como `app.seudominio.com.br`, para `bora`, porta `3000`, com certificado e HTTPS forçado. O login exige HTTPS. Em Advanced, use `client_max_body_size 8m;`.
4. Confira `https://SEU-DOMINIO/api/saude`, entre com a conta criada e troque a senha em **Conta**. Depois apague `ADMIN_PASSWORD` das variáveis.

5. Teste a consulta de resultados a partir do servidor. Se aparecer `SEM RESPOSTA`, o resultado pode ser digitado na tela:

   ```sh
   docker exec bora-app-1 node server/conferir-caixa.ts
   ```

Se houver outro proxy antes do Nginx, como a nuvem laranja ou um túnel do Cloudflare, defina `PROXIES=2`. Isso mantém correto o limite de tentativas de senha por endereço.

### Entrar com o Google

Sem esta configuração, o botão não aparece.

1. No [Google Cloud](https://console.cloud.google.com/), crie um projeto e preencha a tela de permissão OAuth como **Externo**.
2. Em **Credenciais**, crie um **ID do cliente OAuth** do tipo **Aplicativo da Web**.
3. Em **URIs de redirecionamento autorizados**, inclua `https://SEU-DOMINIO/api/publico/google/retorno`.
4. Preencha `SITE` (como `https://SEU-DOMINIO`), `GOOGLE_ID` e `GOOGLE_SEGREDO` nas variáveis da stack e atualize.

Enquanto a tela de permissão estiver em teste, só os e-mails incluídos como testadores conseguem entrar. Publique o aplicativo para liberar os outros.

### Mais de uma instalação

Cada instalação é uma stack separada, com nome, `.env`, senha, volume e domínio próprios. Dê a cada uma um `APELIDO` diferente, que é o nome usado no Nginx Proxy Manager. Nada é compartilhado entre elas.

`MODULOS` escolhe o que cada instalação oferece, como `MODULOS=churrasco,almoco,games`. Vazio, liga todos. Os nomes são `boloes`, `churrasco`, `almoco`, `amigo`, `aniversario` e `games`. O nome antigo, `rpg`, continua valendo. Desligar um módulo esconde os eventos dele, sem apagar nada.

`MODO=privado` é o único que funciona por enquanto. O `publico` depende da confirmação de e-mail e das regras do site, e o servidor recusa iniciar com ele.

### Atualizar para uma versão nova

Faça um [backup](#backup), gere a imagem da versão nova e atualize a stack. O banco se ajusta sozinho na primeira partida. Para voltar à versão anterior, ponha a imagem dela em `BORA_IMAGE` e restaure o backup.

### Atualizar a partir do Cota Certa

1. Faça um backup.
2. Mantenha o nome da stack antiga, porque o volume com os dados leva esse nome.
3. No `.env`, use `BANCO_NOME=cota_certa`, `BANCO_USUARIO=cota_certa` e `APELIDO=cota-certa`.
4. Atualize a stack. Na primeira partida, cada grupo vira uma turma, e a primeira conta vira a do dono do servidor. Os links já enviados continuam valendo.

## Aplicativo de Android

O aplicativo abre o BORA do servidor que a pessoa escolher, então as telas estão sempre na versão do servidor. Ele acrescenta:

- **Comprovante direto do banco:** toque em **Compartilhar** no aplicativo do banco e escolha o BORA. Ele abre o que falta pagar, e o arquivo já vai em **Enviar comprovante**.
- **Avisos na tela:** em **Avisos**, toque em **Ligar ou desligar avisos**. O aplicativo pergunta ao seu servidor a cada 15 minutos, mesmo fechado, sem passar pelo Google. Com pouca bateria, pode demorar mais.
- **Próximo evento na tela inicial**, em um widget.
- A câmera para o comprovante, o PDF em Downloads, a agenda do celular e o botão de voltar.

Na primeira tela, dá para ver a demonstração sem internet. Funciona do Android 8 em diante.

O servidor precisa de HTTPS com certificado válido. Entrar com o Google não funciona dentro do aplicativo, porque o Google bloqueia; quem usa essa opção entra com e-mail e senha.

Para gerar o APK, é preciso o JDK 17 e o SDK do Android 36, com `JAVA_HOME` e `ANDROID_HOME` apontando para eles:

```sh
npm ci
npm run demo:android   # grava a demonstração dentro do aplicativo
cd android
./gradlew assembleRelease -Pbora.servidor=app.seudominio.com.br
```

O APK sai em `android/app/build/outputs/apk/release`. `bora.servidor` é opcional e deixa o endereço já escrito na primeira tela. A versão é a do `package.json`.

Sem assinatura, o Android não instala o APK. Crie uma chave com o `keytool`, guarde-a **fora do repositório** e aponte `BORA_CHAVE` para um arquivo `.properties` com `arquivo` (caminho da chave), `nome` e `senha`. Todas as versões precisam da mesma chave: sem ela, quem já instalou teria que desinstalar para atualizar.

`./gradlew assembleDebug` gera uma versão de teste, que não precisa de chave e aceita `http://localhost:3000` depois de `adb reverse tcp:3000 tcp:3000`.

## Backup

Comprovantes, fotos e as chaves que cifram o amigo secreto e as duas etapas ficam no banco, então um arquivo leva tudo. Guarde-o em lugar seguro:

```sh
umask 077
docker exec bora-db-1 pg_dump -U bora -Fc bora > "bora-$(date +%F).dump"
```

Para restaurar, no mesmo servidor ou em um novo, troque o banco por um vazio e leia a cópia. O que entrou depois dela se perde, então faça antes um backup do banco atual, se ele ainda abrir:

```sh
docker stop bora-app-1
docker exec bora-db-1 dropdb -U bora --if-exists bora
docker exec bora-db-1 createdb -U bora bora
docker exec bora-db-1 psql -U bora -d bora -c 'CREATE ROLE bora_app NOLOGIN'
docker exec -i bora-db-1 pg_restore -U bora -d bora < bora-AAAA-MM-DD.dump
docker start bora-app-1
```

O papel `bora_app` isola as turmas e não vem no arquivo. Se ele já existe nesse servidor, o comando avisa, e basta seguir. Para voltar a uma versão anterior, atualize a stack com a imagem dela em vez do último comando.

## Desenvolvimento

```sh
cp .env.example .env   # inclua PGHOST, PGDATABASE, PGUSER e PGPASSWORD do seu PostgreSQL
npm run dev            # API na 3000 e Vite na 5173
npm test               # regras, API e segurança, com PostgreSQL embutido
npm run build          # confere tipos e gera a interface
```

### Versões

O número fica no `package.json` e aparece na tela de entrada. Toda atualização muda a versão, conforme a importância:

| O que mudou | Exemplo |
| --- | --- |
| Correção, texto ou ajuste visual | 0.0.2 → 0.0.3 |
| Função ou módulo novo | 0.0.3 → 0.1.0 |
| Lançamento, ou mudança que exige ação de quem instala | 0.1.0 → 1.0.0 |

Use `npm version patch`, `minor` ou `major` com `--no-git-tag-version`, e troque também a versão da imagem no `compose.yaml` e neste arquivo. Conte o que mudou no [CHANGELOG.md](CHANGELOG.md) e marque o commit com `git tag v0.8.0`, com o número novo.

| Pasta | Conteúdo |
| --- | --- |
| `shared/` | Regras usadas pelo servidor e pela interface: loterias, Pix, divisão de gastos, sorteio, times, datas e quantidades do churrasco |
| `server/` | API em Fastify e migrações do PostgreSQL |
| `src/` | Interface em React e Tailwind |
| `android/` | Aplicativo de Android, em Java e sem bibliotecas de fora |

Quando a Caixa reajustar preços, altere só `shared/loterias.ts`. O atalho da Mega da Virada aparece e some sozinho: vale para o concurso da Mega-Sena de 31 de dezembro ou 1º de janeiro.

## Contribuir

Veja [CONTRIBUTING.md](CONTRIBUTING.md). Para avisar sobre uma falha de segurança, siga o [SECURITY.md](SECURITY.md), sem abrir issue.

## Licença

[MIT](LICENSE). As fontes, os ícones e as bibliotecas de outros projetos estão em [CREDITOS.md](CREDITOS.md).

# BORA

Sistema para amigos e famílias organizarem os eventos do ano. Hoje tem o módulo **Bolões**. Churrasco, almoço, amigo secreto, aniversário e RPG estão no [projeto](docs/superpowers/specs/2026-12-23-bora-design.md).

## Turmas e contas

Uma **turma** reúne pessoas e eventos. A mesma conta pode estar em várias.

| Quem | O que pode |
| --- | --- |
| Dono do servidor | Criar turmas e gerar link para quem esqueceu a senha |
| Administrador da turma | Convidar, ver contatos, cadastrar o Pix e gerir todos os eventos |
| Membro com conta | Ver a agenda, criar eventos e gerir os que criou |
| Pessoa sem conta | Participar, pagar e enviar comprovante pelo link pessoal |

O convite vale 7 dias e pode ser cancelado. O convite feito a partir de um contato vale uma vez e mantém o histórico da pessoa.

**Separação dos dados.** Toda rota de turma passa por `server/acesso.ts`, que confere a conta e o papel. Depois, a consulta roda em uma transação em que o próprio PostgreSQL esconde as outras turmas. `tests/contas.test.ts` tenta cada rota com uma conta de fora e falha se surgir uma rota sem classificação.

## Como funciona um bolão

1. Quem administra cria a turma, cola a lista de pessoas e cadastra a chave Pix. Um bolão pode ter uma chave própria.
2. Abre um bolão com loteria, data, prazo e valor da cota.
3. Cada pessoa recebe um link próprio, com o código Pix no valor certo e o envio do comprovante. Não precisa de senha.
4. O organizador confere os comprovantes, registra os jogos e publica a foto do bilhete.
5. Ao fechar o bolão, jogos, cotas e pagamentos travam.
6. Depois do sorteio, o sistema confere os acertos e divide o prêmio entre as cotas pagas.

A tela **Resultados** mostra o último concurso das nove loterias, com a premiação e a busca por concurso.

| Link | Quem recebe | O que mostra |
| --- | --- | --- |
| `/b/...` | A turma toda | Jogos, bilhete, contas, quem pagou e histórico |
| `/p/...` | Uma pessoa | O mesmo, mais o Pix e o comprovante dela |

Quem tem um link consegue abri-lo, então o link pessoal deve ir só para o dono. Telefones, sobrenomes, chave Pix e comprovantes não aparecem no link da turma.

## Regras de transparência

- Toda alteração em cotas, pagamentos, jogos, datas e resultado entra em um histórico que todos veem.
- Bolão fechado só reabre antes do sorteio, com motivo registrado.
- Jogo ou foto incluídos depois do horário do sorteio ficam marcados e não podem ser removidos.
- Depois do sorteio, data, loteria, concurso, participantes e cotas não mudam mais. Pagamentos confirmados nessa hora ficam marcados.
- Bolão que já teve pagamento não pode ser excluído, só cancelado.
- Trocar a chave Pix da turma ou do bolão aparece no histórico, sem mostrar a chave.
- Só cotas pagas entram na divisão. Os centavos que não dividem por igual aparecem na tela.

O sistema não movimenta dinheiro nem faz apostas. O Pix cai direto na conta de quem organiza.

## De onde vêm os resultados

1. Portal de Loterias da Caixa, a fonte principal.
2. [Loterias API](https://github.com/guto-alves/loterias-api), comunitária e de código aberto, só quando a Caixa não responde.

As respostas ficam guardadas por 10 minutos, e a tela e o histórico dizem qual fonte foi usada. Se as duas falharem, o resultado pode ser digitado. Os trevos de cada loteria são desenhos próprios, em `src/ui/marca.tsx`, e não os logotipos oficiais da Caixa.

## Ver a demonstração

Precisa só do Node.js 24 (ou 22.18 em diante). Usa dados fictícios em memória.

```sh
npm ci
npm run demo
```

O terminal mostra o endereço, as duas contas de demonstração e os links.

## Instalar no servidor (Portainer e Nginx Proxy Manager)

1. Copie o projeto para o servidor e gere a imagem:

   ```sh
   docker build --tag bora:2.0.0 .
   ```

2. No Portainer, crie a stack `bora` com o `compose.yaml` e as variáveis de `.env.example`. A rede `proxy` precisa existir.
3. No Nginx Proxy Manager, encaminhe o domínio para `bora`, porta `3000`, com certificado e HTTPS forçado. O login exige HTTPS. Em Advanced, use `client_max_body_size 8m;`.
4. Confira `https://SEU-DOMINIO/api/saude`, entre com a conta criada e troque a senha em **Conta**. Depois apague `ADMIN_PASSWORD` das variáveis.

5. Teste a consulta de resultados a partir do servidor. Se aparecer `SEM RESPOSTA`, o resultado pode ser digitado na tela:

   ```sh
   docker exec bora-app-1 node server/conferir-caixa.ts
   ```

Se houver outro proxy antes do Nginx, como um túnel da Cloudflare, defina `PROXIES=2`. Isso mantém correto o limite de tentativas de senha por endereço.

### Mais de uma instalação

Cada instalação é uma stack separada, com nome, `.env`, senha, volume e domínio próprios. Dê a cada uma um `APELIDO` diferente, que é o nome usado no Nginx Proxy Manager. Nada é compartilhado entre elas.

`MODO=privado` é o único que funciona por enquanto. O `publico` depende da confirmação de e-mail e das regras do site, e o servidor recusa iniciar com ele.

### Atualizar a partir do Cota Certa

1. Faça um backup.
2. Mantenha o nome da stack antiga, porque o volume com os dados leva esse nome.
3. No `.env`, use `BANCO_NOME=cota_certa`, `BANCO_USUARIO=cota_certa` e `APELIDO=cota-certa`.
4. Atualize a stack. Na primeira partida, cada grupo vira uma turma, e a primeira conta vira a do dono do servidor. Os links já enviados continuam valendo.

## Backup

Comprovantes e fotos ficam no banco, então um arquivo leva tudo:

```sh
umask 077
docker exec bora-db-1 pg_dump -U bora -Fc bora > "bora-$(date +%F).dump"
```

Para restaurar em um servidor novo, crie antes o papel que isola as turmas:

```sh
docker exec bora-db-1 psql -U bora -d bora -c 'CREATE ROLE bora_app NOLOGIN'
docker exec -i bora-db-1 pg_restore -U bora -d bora --clean --if-exists < bora-AAAA-MM-DD.dump
```

Se o app já iniciou nesse servidor, o papel existe e o primeiro comando avisa isso.

## Desenvolvimento

```sh
cp .env.example .env   # inclua PGHOST, PGDATABASE, PGUSER e PGPASSWORD do seu PostgreSQL
npm run dev            # API na 3000 e Vite na 5173
npm test               # regras, API e segurança, com PostgreSQL embutido
npm run build          # confere tipos e gera a interface
```

| Pasta | Conteúdo |
| --- | --- |
| `shared/` | Regras das loterias, preços e Pix, usados pelo servidor e pela interface |
| `server/` | API em Fastify e migrações do PostgreSQL |
| `src/` | Interface em React e Tailwind |

Quando a Caixa reajustar preços, altere só `shared/loterias.ts`. O atalho da Mega da Virada fica em `src/paginas/FormBolao.tsx` e some sozinho depois do sorteio.

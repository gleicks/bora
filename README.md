# Cota Certa

Sistema para organizar bolões de loteria entre amigos: contatos, cotas, Pix, comprovantes, jogos, bilhete oficial, resultado e divisão do prêmio.

## Como funciona

1. O organizador cria um grupo, cola a lista de pessoas e cadastra a chave Pix.
2. Abre um bolão com loteria, data, prazo e valor da cota.
3. Cada pessoa recebe um link próprio, com o código Pix no valor certo e o envio do comprovante. Não precisa de senha.
4. O organizador confere os comprovantes, registra os jogos e publica a foto do bilhete.
5. Ao fechar o bolão, jogos, cotas e pagamentos travam.
6. Depois do sorteio, o sistema confere os acertos e divide o prêmio entre as cotas pagas.

A tela **Resultados** mostra o último concurso das nove loterias, com a premiação e a busca por concurso.

| Link | Quem recebe | O que mostra |
| --- | --- | --- |
| `/b/...` | O grupo todo | Jogos, bilhete, contas, quem pagou e histórico |
| `/p/...` | Uma pessoa | O mesmo, mais o Pix e o comprovante dela |

Quem tem um link consegue abri-lo, então o link pessoal deve ir só para o dono. Telefones, sobrenomes, chave Pix e comprovantes não aparecem no link do grupo.

## Regras de transparência

- Toda alteração em cotas, pagamentos, jogos, datas e resultado entra em um histórico que todos veem.
- Bolão fechado só reabre antes do sorteio, com motivo registrado.
- Jogo ou foto incluídos depois do horário do sorteio ficam marcados e não podem ser removidos.
- Depois do sorteio, data, loteria, concurso, participantes e cotas não mudam mais. Pagamentos confirmados nessa hora ficam marcados.
- Bolão que já teve pagamento não pode ser excluído, só cancelado.
- Só cotas pagas entram na divisão. Os centavos que não dividem por igual aparecem na tela.

O sistema não movimenta dinheiro nem faz apostas. O Pix cai direto na conta do organizador.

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

O terminal mostra o endereço, a conta de demonstração e os links.

## Instalar no servidor (Portainer e Nginx Proxy Manager)

1. Copie o projeto para o servidor e gere a imagem:

   ```sh
   docker build --tag cota-certa:1.0.0 .
   ```

2. No Portainer, crie a stack `cota-certa` com o `compose.yaml` e as variáveis de `.env.example`. A rede `proxy` precisa existir.
3. No Nginx Proxy Manager, encaminhe o domínio para `cota-certa`, porta `3000`, com certificado e HTTPS forçado. O login exige HTTPS. Em Advanced, use `client_max_body_size 8m;`.
4. Confira `https://SEU-DOMINIO/api/saude`, entre com a conta criada e troque a senha em **Sua conta**. Depois apague `ADMIN_PASSWORD` das variáveis.

5. Teste a consulta de resultados a partir do servidor. Se aparecer `SEM RESPOSTA`, o resultado pode ser digitado na tela:

   ```sh
   docker exec cota-certa-app-1 node server/conferir-caixa.ts
   ```

Se houver outro proxy antes do Nginx, como um túnel da Cloudflare, defina `PROXIES=2`. Isso mantém correto o limite de tentativas de senha por endereço.

## Backup

Comprovantes e fotos ficam no banco, então um arquivo leva tudo:

```sh
umask 077
docker exec cota-certa-db-1 pg_dump -U cota_certa -Fc cota_certa > "cota-certa-$(date +%F).dump"
```

Para restaurar em um banco vazio:

```sh
docker exec -i cota-certa-db-1 pg_restore -U cota_certa -d cota_certa --clean --if-exists < cota-certa-AAAA-MM-DD.dump
```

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

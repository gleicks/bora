# Como contribuir

Sugestões e correções são bem-vindas. Para algo maior que um ajuste, abra antes uma issue contando o problema.

Falha de segurança não vai em issue: veja [SECURITY.md](SECURITY.md).

## Preparar

Precisa só do Node.js 24 (ou 22.18 em diante). Os testes e a demonstração usam um PostgreSQL embutido.

```sh
npm ci
npm run demo   # abre o sistema com dados fictícios
npm test
npm run build  # confere os tipos e gera a interface
```

## Antes de enviar

- `npm test` e `npm run build` precisam passar. O GitHub confere os dois em cada pull request.
- O código, os comentários e a interface são em português do Brasil.
- Regra nova ganha teste. Rota nova entra no teste de isolamento entre turmas, e tela nova, em `shared/paginas.ts`. Os testes avisam se faltar.
- Migração já publicada não muda: crie outra em `server/migrations`.
- Nunca envie dados reais de pessoas, comprovantes, chaves ou senhas. Use os nomes fictícios da demonstração.
- Conte a mudança em [CHANGELOG.md](CHANGELOG.md), em "Próxima versão".

Ao enviar, você concorda em publicar a sua contribuição sob a [licença MIT](LICENSE).

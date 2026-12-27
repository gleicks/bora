-- Dinheiro que quem organiza precisa devolver, porque a própria pessoa tirou cotas que já tinha pagado. Quando é quem organiza que muda as cotas, nada fica pendente aqui.
CREATE TABLE devolucoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  -- De um bolão ou de um evento, nunca dos dois.
  bolao_id uuid,
  participacao_id uuid,
  evento_id uuid,
  pagamento_id uuid,
  -- Nula na vaquinha, em que não há cota.
  cotas integer CHECK (cotas > 0),
  valor integer NOT NULL CHECK (valor > 0),
  criado_em timestamptz NOT NULL DEFAULT now(),
  -- Nula enquanto o dinheiro não voltou.
  feita_em timestamptz,
  CHECK (num_nonnulls(participacao_id, pagamento_id) = 1),
  CHECK ((bolao_id IS NULL) = (participacao_id IS NULL) AND (evento_id IS NULL) = (pagamento_id IS NULL)),
  FOREIGN KEY (turma_id, bolao_id) REFERENCES boloes (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, participacao_id) REFERENCES participacoes (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id, pagamento_id) REFERENCES pagamentos (turma_id, evento_id, id) ON DELETE CASCADE
);
CREATE INDEX ON devolucoes (bolao_id);
CREATE INDEX ON devolucoes (evento_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON devolucoes TO bora_app;
ALTER TABLE devolucoes ENABLE ROW LEVEL SECURITY;
CREATE POLICY so_a_turma ON devolucoes TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);

-- Um pedido aprovado que uma alteração posterior já engloba. Desfazer a aprovação dele descontaria duas vezes.
ALTER TABLE pedidos_cota DROP CONSTRAINT pedidos_cota_situacao_check;
ALTER TABLE pedidos_cota ADD CONSTRAINT pedidos_cota_situacao_check CHECK (situacao IN ('aberto', 'aprovado', 'recusado', 'ajustado'));

-- Quantas partes a pessoa tem no racha de um jogo.
ALTER TABLE convidados ADD COLUMN cotas integer NOT NULL DEFAULT 1 CHECK (cotas BETWEEN 1 AND 20);

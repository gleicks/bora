-- Cotas a mais, pedidas por quem já teve o pagamento confirmado. O que foi pago não muda: o pedido só soma nas cotas, ou no valor do pagamento, quando quem organiza aprova.
CREATE TABLE pedidos_cota (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  -- De um bolão ou de um evento, nunca dos dois.
  bolao_id uuid,
  participacao_id uuid,
  evento_id uuid,
  pagamento_id uuid,
  -- Nula na vaquinha, em que cada um escolhe quanto dá.
  cotas integer CHECK (cotas > 0),
  valor integer NOT NULL CHECK (valor > 0),
  situacao text NOT NULL DEFAULT 'aberto' CHECK (situacao IN ('aberto', 'aprovado', 'recusado')),
  motivo_recusa text NOT NULL DEFAULT '',
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (turma_id, id),
  CHECK (num_nonnulls(participacao_id, pagamento_id) = 1),
  CHECK ((bolao_id IS NULL) = (participacao_id IS NULL) AND (evento_id IS NULL) = (pagamento_id IS NULL)),
  FOREIGN KEY (turma_id, bolao_id) REFERENCES boloes (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, participacao_id) REFERENCES participacoes (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id, pagamento_id) REFERENCES pagamentos (turma_id, evento_id, id) ON DELETE CASCADE
);
-- Cada pessoa espera a resposta de um pedido antes de fazer outro.
CREATE UNIQUE INDEX um_pedido_por_participacao ON pedidos_cota (participacao_id) WHERE situacao = 'aberto';
CREATE UNIQUE INDEX um_pedido_por_pagamento ON pedidos_cota (pagamento_id) WHERE situacao = 'aberto';
CREATE INDEX ON pedidos_cota (bolao_id);
CREATE INDEX ON pedidos_cota (evento_id);

-- O comprovante de um pedido continua ligado à participação ou ao pagamento. No bolão, um arquivo sem participação é foto do bilhete, que a turma inteira vê.
ALTER TABLE arquivos ADD COLUMN pedido_id uuid;
ALTER TABLE arquivos ADD CHECK (pedido_id IS NULL OR participacao_id IS NOT NULL);
ALTER TABLE arquivos ADD FOREIGN KEY (turma_id, pedido_id) REFERENCES pedidos_cota (turma_id, id) ON DELETE CASCADE;
CREATE INDEX ON arquivos (pedido_id) WHERE pedido_id IS NOT NULL;
ALTER TABLE anexos ADD COLUMN pedido_id uuid;
ALTER TABLE anexos ADD CHECK (pedido_id IS NULL OR pagamento_id IS NOT NULL);
ALTER TABLE anexos ADD FOREIGN KEY (turma_id, pedido_id) REFERENCES pedidos_cota (turma_id, id) ON DELETE CASCADE;
CREATE INDEX ON anexos (pedido_id) WHERE pedido_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON pedidos_cota TO bora_app;
ALTER TABLE pedidos_cota ENABLE ROW LEVEL SECURITY;
CREATE POLICY so_a_turma ON pedidos_cota TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);

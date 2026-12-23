CREATE TABLE usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  email text NOT NULL UNIQUE,
  senha_hash text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessoes (
  token_hash text PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);

CREATE TABLE grupos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dono_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  nome text NOT NULL,
  descricao text NOT NULL DEFAULT '',
  pix_tipo text,
  pix_chave text,
  pix_titular text NOT NULL DEFAULT '',
  pix_cidade text NOT NULL DEFAULT '',
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON grupos (dono_id);

CREATE TABLE pessoas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grupo_id uuid NOT NULL REFERENCES grupos ON DELETE CASCADE,
  nome text NOT NULL,
  telefone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  observacao text NOT NULL DEFAULT '',
  ativo boolean NOT NULL DEFAULT true,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON pessoas (grupo_id);

CREATE TABLE boloes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grupo_id uuid NOT NULL REFERENCES grupos ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  titulo text NOT NULL,
  loteria text NOT NULL,
  concurso integer,
  sorteio_em timestamptz NOT NULL,
  pagar_ate timestamptz NOT NULL,
  valor_cota integer NOT NULL CHECK (valor_cota > 0),
  outros_custos integer NOT NULL DEFAULT 0 CHECK (outros_custos >= 0),
  recado text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'fechado', 'apurado', 'cancelado')),
  -- { dezenas, dezenas2, extra, rateio, fonte }
  resultado jsonb,
  -- Total recebido da Caixa, em centavos.
  premio bigint CHECK (premio >= 0),
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON boloes (grupo_id);

CREATE TABLE participacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bolao_id uuid NOT NULL REFERENCES boloes ON DELETE CASCADE,
  pessoa_id uuid NOT NULL REFERENCES pessoas,
  token text NOT NULL UNIQUE,
  cotas integer NOT NULL CHECK (cotas > 0),
  pagamento text NOT NULL DEFAULT 'pendente' CHECK (pagamento IN ('pendente', 'em_analise', 'pago')),
  pago_em timestamptz,
  motivo_recusa text NOT NULL DEFAULT '',
  premio_pago_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bolao_id, pessoa_id)
);
CREATE INDEX ON participacoes (pessoa_id);

CREATE TABLE jogos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bolao_id uuid NOT NULL REFERENCES boloes ON DELETE CASCADE,
  dezenas integer[] NOT NULL,
  extra text,
  preco integer NOT NULL,
  apos_sorteio boolean NOT NULL DEFAULT false,
  ordem bigint GENERATED ALWAYS AS IDENTITY,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON jogos (bolao_id);

-- Comprovantes (ligados a uma participação) e fotos do bilhete oficial (ligadas só ao bolão).
-- Ficam no banco para que um único backup leve tudo.
CREATE TABLE arquivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bolao_id uuid NOT NULL REFERENCES boloes ON DELETE CASCADE,
  participacao_id uuid REFERENCES participacoes ON DELETE CASCADE,
  mime text NOT NULL,
  tamanho integer NOT NULL,
  conteudo bytea NOT NULL,
  apos_sorteio boolean NOT NULL DEFAULT false,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON arquivos (bolao_id);
CREATE INDEX ON arquivos (participacao_id);

-- Registro visível para todos os participantes. O sistema só insere, nunca altera.
CREATE TABLE historico (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bolao_id uuid NOT NULL REFERENCES boloes ON DELETE CASCADE,
  autor text NOT NULL,
  texto text NOT NULL,
  em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON historico (bolao_id);

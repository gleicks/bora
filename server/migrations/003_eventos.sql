-- Aniversário: dia e mês à vista da turma; o ano, só de quem administra e da própria pessoa.
ALTER TABLE pessoas ADD COLUMN nasc_dia smallint CHECK (nasc_dia BETWEEN 1 AND 31);
ALTER TABLE pessoas ADD COLUMN nasc_mes smallint CHECK (nasc_mes BETWEEN 1 AND 12);
ALTER TABLE pessoas ADD COLUMN nasc_ano smallint CHECK (nasc_ano BETWEEN 1900 AND 2100);

-- Chaves geradas pelo servidor. O papel das turmas não tem acesso.
CREATE TABLE segredos (nome text PRIMARY KEY, valor text NOT NULL);

CREATE TABLE campanhas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid REFERENCES turmas ON DELETE CASCADE,
  nome text NOT NULL,
  sistema text NOT NULL DEFAULT '',
  mestre_id uuid NOT NULL,
  organizador_id uuid REFERENCES usuarios ON DELETE SET NULL,
  local text NOT NULL DEFAULT '',
  mapa text NOT NULL DEFAULT '',
  recado text NOT NULL DEFAULT '',
  -- A regra vem da data da primeira sessão: "todo primeiro sábado".
  inicio timestamptz NOT NULL,
  frequencia text NOT NULL CHECK (frequencia IN ('semanal', 'quinzenal', 'mensal', 'avulsa')),
  minimo integer NOT NULL DEFAULT 0 CHECK (minimo >= 0),
  status text NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'encerrada')),
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (turma_id, id),
  FOREIGN KEY (turma_id, mestre_id) REFERENCES pessoas (turma_id, id)
);

CREATE TABLE campanha_jogadores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  campanha_id uuid NOT NULL,
  pessoa_id uuid NOT NULL,
  token text NOT NULL UNIQUE,
  personagem text NOT NULL DEFAULT '',
  UNIQUE (campanha_id, pessoa_id),
  FOREIGN KEY (turma_id, campanha_id) REFERENCES campanhas (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, pessoa_id) REFERENCES pessoas (turma_id, id)
);

CREATE TABLE eventos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid REFERENCES turmas ON DELETE CASCADE,
  modulo text NOT NULL CHECK (modulo IN ('churrasco', 'almoco', 'amigo', 'festa', 'vaquinha', 'rpg')),
  -- Link geral. A vaquinha não tem.
  token text UNIQUE,
  titulo text NOT NULL,
  em timestamptz NOT NULL,
  local text NOT NULL DEFAULT '',
  mapa text NOT NULL DEFAULT '',
  recado text NOT NULL DEFAULT '',
  responder_ate timestamptz,
  status text NOT NULL DEFAULT 'marcado' CHECK (status IN ('marcado', 'encerrado', 'cancelado')),
  organizador_id uuid REFERENCES usuarios ON DELETE SET NULL,
  -- Aniversariante da festa ou da vaquinha.
  homenageado_id uuid,
  campanha_id uuid,
  -- Horário que a regra da campanha previu. Fica igual quando a sessão muda de dia, para ela não ser criada de novo.
  previsto_em timestamptz,
  resumo text NOT NULL DEFAULT '',
  -- Opções de cada módulo: regra das crianças, quantidades, faixa de preço, meta.
  dados jsonb NOT NULL DEFAULT '{}',
  pix_tipo text,
  pix_chave text,
  pix_titular text NOT NULL DEFAULT '',
  pix_cidade text NOT NULL DEFAULT '',
  contas_em timestamptz,
  sorteio_em timestamptz,
  sorteio_num integer NOT NULL DEFAULT 0,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (turma_id, id),
  UNIQUE (campanha_id, previsto_em),
  CHECK (modulo <> 'vaquinha' OR (token IS NULL AND homenageado_id IS NOT NULL)),
  CHECK ((modulo = 'rpg') = (campanha_id IS NOT NULL)),
  FOREIGN KEY (turma_id, homenageado_id) REFERENCES pessoas (turma_id, id),
  FOREIGN KEY (turma_id, campanha_id) REFERENCES campanhas (turma_id, id) ON DELETE CASCADE
);
CREATE INDEX ON eventos (turma_id);

CREATE TABLE convidados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  pessoa_id uuid NOT NULL,
  token text NOT NULL UNIQUE,
  resposta text CHECK (resposta IN ('vou', 'talvez', 'nao')),
  -- Acompanhantes, além da própria pessoa.
  adultos integer NOT NULL DEFAULT 0 CHECK (adultos BETWEEN 0 AND 20),
  criancas integer NOT NULL DEFAULT 0 CHECK (criancas BETWEEN 0 AND 20),
  sem_carne integer NOT NULL DEFAULT 0 CHECK (sem_carne >= 0),
  sem_alcool integer NOT NULL DEFAULT 0 CHECK (sem_alcool >= 0),
  divide boolean NOT NULL DEFAULT true,
  -- Dado sensível: só a própria pessoa preenche, e a data registra o consentimento.
  restricao text NOT NULL DEFAULT '',
  restricao_em timestamptz,
  desejos text NOT NULL DEFAULT '',
  pix_tipo text,
  pix_chave text,
  pix_titular text NOT NULL DEFAULT '',
  pix_cidade text NOT NULL DEFAULT '',
  -- Amigo secreto: o par cifrado e o PIN de quem não tem conta.
  tirou text,
  visto_em timestamptz,
  pin_hash text,
  pin_erros integer NOT NULL DEFAULT 0,
  pin_ate timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (restricao = '' OR restricao_em IS NOT NULL),
  UNIQUE (evento_id, pessoa_id),
  UNIQUE (turma_id, evento_id, id),
  FOREIGN KEY (turma_id, evento_id) REFERENCES eventos (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, pessoa_id) REFERENCES pessoas (turma_id, id)
);
CREATE INDEX ON convidados (pessoa_id);

CREATE TABLE itens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  categoria text NOT NULL DEFAULT 'item' CHECK (categoria IN ('prato', 'acompanhamento', 'sobremesa', 'bebida', 'item')),
  nome text NOT NULL,
  quantidade text NOT NULL DEFAULT '',
  responsavel_id uuid,
  ordem bigint GENERATED ALWAYS AS IDENTITY,
  FOREIGN KEY (turma_id, evento_id) REFERENCES eventos (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id, responsavel_id) REFERENCES convidados (turma_id, evento_id, id) ON DELETE SET NULL (responsavel_id)
);
CREATE INDEX ON itens (evento_id);

CREATE TABLE despesas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  convidado_id uuid NOT NULL,
  descricao text NOT NULL,
  valor integer NOT NULL CHECK (valor > 0),
  criado_em timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (turma_id, evento_id) REFERENCES eventos (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id, convidado_id) REFERENCES convidados (turma_id, evento_id, id)
);
CREATE INDEX ON despesas (evento_id);

-- Quem paga quanto a quem. Na vaquinha, para_id fica vazio e o Pix é o do evento.
CREATE TABLE pagamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  de_id uuid NOT NULL,
  para_id uuid,
  valor integer NOT NULL CHECK (valor > 0),
  situacao text NOT NULL DEFAULT 'pendente' CHECK (situacao IN ('pendente', 'em_analise', 'pago')),
  motivo_recusa text NOT NULL DEFAULT '',
  pago_em timestamptz,
  UNIQUE (turma_id, evento_id, id),
  FOREIGN KEY (turma_id, evento_id) REFERENCES eventos (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id, de_id) REFERENCES convidados (turma_id, evento_id, id),
  FOREIGN KEY (turma_id, evento_id, para_id) REFERENCES convidados (turma_id, evento_id, id)
);
CREATE INDEX ON pagamentos (evento_id);
CREATE UNIQUE INDEX uma_contribuicao ON pagamentos (de_id) WHERE para_id IS NULL;

CREATE TABLE anexos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  pagamento_id uuid NOT NULL,
  mime text NOT NULL,
  tamanho integer NOT NULL,
  conteudo bytea NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (turma_id, evento_id, pagamento_id) REFERENCES pagamentos (turma_id, evento_id, id) ON DELETE CASCADE
);
CREATE INDEX ON anexos (pagamento_id);

-- "Ana não tira Beto."
CREATE TABLE restricoes_sorteio (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  de_id uuid NOT NULL,
  para_id uuid NOT NULL CHECK (para_id <> de_id),
  UNIQUE (de_id, para_id),
  FOREIGN KEY (turma_id, evento_id, de_id) REFERENCES convidados (turma_id, evento_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id, para_id) REFERENCES convidados (turma_id, evento_id, id) ON DELETE CASCADE
);

CREATE TABLE presentes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  nome text NOT NULL,
  link text NOT NULL DEFAULT '',
  reservado_id uuid,
  -- Retirado pelo aniversariante. Quem reservou continua vendo, para não comprar à toa.
  retirado boolean NOT NULL DEFAULT false,
  ordem bigint GENERATED ALWAYS AS IDENTITY,
  FOREIGN KEY (turma_id, evento_id) REFERENCES eventos (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id, reservado_id) REFERENCES convidados (turma_id, evento_id, id) ON DELETE SET NULL (reservado_id)
);
CREATE INDEX ON presentes (evento_id);

CREATE TABLE historico_eventos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  autor text NOT NULL,
  texto text NOT NULL,
  em timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (turma_id, evento_id) REFERENCES eventos (turma_id, id) ON DELETE CASCADE
);
CREATE INDEX ON historico_eventos (evento_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON campanhas, campanha_jogadores, eventos, convidados, itens, despesas, pagamentos, anexos, restricoes_sorteio, presentes TO bora_app;
GRANT SELECT, INSERT ON historico_eventos TO bora_app;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['campanhas', 'campanha_jogadores', 'eventos', 'convidados', 'itens', 'despesas', 'pagamentos', 'anexos', 'restricoes_sorteio', 'presentes', 'historico_eventos'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('CREATE POLICY so_a_turma ON %I TO bora_app USING (turma_id = nullif(current_setting(''bora.turma'', true), '''')::uuid)', t); END LOOP; END $$;

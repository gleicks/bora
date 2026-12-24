-- Conta bloqueada pelo dono do servidor. Nada se apaga, e desbloquear devolve o acesso.
ALTER TABLE usuarios ADD COLUMN bloqueado_em timestamptz;
ALTER TABLE usuarios ADD CHECK (bloqueado_em IS NULL OR NOT dono_servidor);
-- Só para a pessoa reconhecer qual conta Google está ligada. Quem identifica é google_sub.
ALTER TABLE usuarios ADD COLUMN google_email text;

-- Quem recebe o almoço em casa, para o rodízio.
ALTER TABLE eventos ADD COLUMN anfitriao_id uuid;
ALTER TABLE eventos ADD FOREIGN KEY (turma_id, anfitriao_id) REFERENCES pessoas (turma_id, id) ON DELETE SET NULL (anfitriao_id);
-- De qual evento este foi repetido: o sorteio do amigo secreto evita os pares de lá.
ALTER TABLE eventos ADD COLUMN repete_id uuid;
ALTER TABLE eventos ADD FOREIGN KEY (turma_id, repete_id) REFERENCES eventos (turma_id, id) ON DELETE SET NULL (repete_id);
-- Times de uma partida e o placar: [{ "ids": [pessoa], "pontos": 3 }].
ALTER TABLE eventos ADD COLUMN times jsonb;
-- Cartão da vaquinha: cada um escreve uma mensagem. É o único link da vaquinha que o aniversariante abre.
ALTER TABLE eventos ADD COLUMN cartao_token text UNIQUE;
ALTER TABLE convidados ADD COLUMN cartao text NOT NULL DEFAULT '';

-- Vagas dos jogos. A fila de espera segue a ordem em que cada um respondeu "vou".
ALTER TABLE campanhas ADD COLUMN maximo integer NOT NULL DEFAULT 0 CHECK (maximo >= 0);
ALTER TABLE convidados ADD COLUMN vou_em timestamptz;
UPDATE convidados SET vou_em = criado_em WHERE resposta = 'vou';

-- Item criado pela lista de compras do churrasco, para a quantidade poder ser atualizada.
ALTER TABLE itens ADD COLUMN compra boolean NOT NULL DEFAULT false;
-- O que o prato contém. Nulo é quem não informou, e vazio é quem disse que não tem nada da lista.
ALTER TABLE itens ADD COLUMN contem text[];

-- Compra feita com o dinheiro da vaquinha: ninguém recebe de volta.
ALTER TABLE despesas ALTER COLUMN convidado_id DROP NOT NULL;
ALTER TABLE despesas ADD UNIQUE (turma_id, evento_id, id);
-- O anexo passa a ser também a nota de um gasto.
ALTER TABLE anexos ALTER COLUMN pagamento_id DROP NOT NULL;
ALTER TABLE anexos ADD COLUMN despesa_id uuid;
ALTER TABLE anexos ADD CHECK (num_nonnulls(pagamento_id, despesa_id) = 1);
ALTER TABLE anexos ADD FOREIGN KEY (turma_id, evento_id, despesa_id) REFERENCES despesas (turma_id, evento_id, id) ON DELETE CASCADE;
CREATE INDEX ON anexos (despesa_id);

-- Grupo que não se tira, como uma família. As linhas do grupo entram e saem juntas.
ALTER TABLE restricoes_sorteio ADD COLUMN grupo uuid;
ALTER TABLE restricoes_sorteio DROP CONSTRAINT restricoes_sorteio_de_id_para_id_key;
ALTER TABLE restricoes_sorteio ADD UNIQUE NULLS NOT DISTINCT (de_id, para_id, grupo);

-- Um presente pode ser dividido, então quem reserva deixa de ser uma pessoa só.
ALTER TABLE presentes ADD COLUMN dividir boolean NOT NULL DEFAULT false;
ALTER TABLE presentes ADD UNIQUE (turma_id, evento_id, id);
CREATE TABLE reservas (
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  presente_id uuid NOT NULL,
  convidado_id uuid NOT NULL,
  PRIMARY KEY (presente_id, convidado_id),
  FOREIGN KEY (turma_id, evento_id, presente_id) REFERENCES presentes (turma_id, evento_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id, convidado_id) REFERENCES convidados (turma_id, evento_id, id) ON DELETE CASCADE
);
INSERT INTO reservas (turma_id, evento_id, presente_id, convidado_id) SELECT turma_id, evento_id, id, reservado_id FROM presentes WHERE reservado_id IS NOT NULL;
ALTER TABLE presentes DROP COLUMN reservado_id;

-- Recados sem nome do amigo secreto. A conversa pertence a quem foi tirado: quem tirou não fica escrito aqui.
CREATE TABLE recados_amigo (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  evento_id uuid NOT NULL,
  convidado_id uuid NOT NULL,
  -- Verdadeiro quando quem escreve é quem tirou.
  do_amigo boolean NOT NULL,
  -- Cifrado com a chave do sorteio.
  texto text NOT NULL,
  em timestamptz NOT NULL DEFAULT now(),
  lido_em timestamptz,
  FOREIGN KEY (turma_id, evento_id, convidado_id) REFERENCES convidados (turma_id, evento_id, id) ON DELETE CASCADE
);
CREATE INDEX ON recados_amigo (convidado_id);

-- Enquete de data: a turma vota antes de o evento existir.
CREATE TABLE enquetes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid REFERENCES turmas ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  titulo text NOT NULL,
  organizador_id uuid REFERENCES usuarios ON DELETE SET NULL,
  -- Encerrada, guarda a data escolhida. Nula é a que terminou sem escolha.
  encerrada_em timestamptz,
  escolhida timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (turma_id, id)
);
CREATE TABLE enquete_datas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  enquete_id uuid NOT NULL,
  em timestamptz NOT NULL,
  UNIQUE (enquete_id, em),
  UNIQUE (turma_id, enquete_id, id),
  FOREIGN KEY (turma_id, enquete_id) REFERENCES enquetes (turma_id, id) ON DELETE CASCADE
);
-- Quem votou. Com conta, é o cadastro da turma; sem conta, o nome digitado e um código guardado no navegador.
CREATE TABLE enquete_votantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  enquete_id uuid NOT NULL,
  pessoa_id uuid,
  nome text NOT NULL,
  token text NOT NULL UNIQUE,
  criado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enquete_id, pessoa_id),
  UNIQUE (turma_id, enquete_id, id),
  FOREIGN KEY (turma_id, enquete_id) REFERENCES enquetes (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, pessoa_id) REFERENCES pessoas (turma_id, id) ON DELETE CASCADE
);
CREATE TABLE enquete_votos (
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid,
  enquete_id uuid NOT NULL,
  votante_id uuid NOT NULL,
  data_id uuid NOT NULL,
  voto text NOT NULL CHECK (voto IN ('sim', 'talvez', 'nao')),
  PRIMARY KEY (votante_id, data_id),
  FOREIGN KEY (turma_id, enquete_id, votante_id) REFERENCES enquete_votantes (turma_id, enquete_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, enquete_id, data_id) REFERENCES enquete_datas (turma_id, enquete_id, id) ON DELETE CASCADE
);

-- Avisos de quem tem conta. O endereço é montado na leitura, porque os links pessoais podem ser trocados.
CREATE TABLE avisos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  -- Vazia nos avisos do servidor, como um pedido de conta.
  turma_id uuid DEFAULT nullif(current_setting('bora.turma', true), '')::uuid REFERENCES turmas ON DELETE CASCADE,
  bolao_id uuid,
  evento_id uuid,
  enquete_id uuid,
  -- Abre a tela de quem organiza, e não a página pessoal.
  gerir boolean NOT NULL DEFAULT false,
  -- O mesmo aviso não se repete para a mesma conta.
  chave text NOT NULL,
  titulo text NOT NULL,
  texto text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  lido_em timestamptz,
  -- Quando foi levado aos aparelhos.
  enviado_em timestamptz,
  UNIQUE (usuario_id, chave),
  FOREIGN KEY (turma_id, bolao_id) REFERENCES boloes (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, evento_id) REFERENCES eventos (turma_id, id) ON DELETE CASCADE,
  FOREIGN KEY (turma_id, enquete_id) REFERENCES enquetes (turma_id, id) ON DELETE CASCADE
);
CREATE INDEX ON avisos (turma_id);
CREATE INDEX ON avisos (criado_em) WHERE enviado_em IS NULL;
-- Navegadores que pediram para avisar na tela. Somem junto com a sessão que os cadastrou.
CREATE TABLE aparelhos (
  endereco text PRIMARY KEY,
  sessao_hash text NOT NULL REFERENCES sessoes ON DELETE CASCADE,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON aparelhos (sessao_hash);

GRANT SELECT, INSERT, UPDATE, DELETE ON reservas, recados_amigo, enquetes, enquete_datas, enquete_votantes, enquete_votos TO bora_app;
GRANT SELECT, INSERT, DELETE ON avisos TO bora_app;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['reservas', 'recados_amigo', 'enquetes', 'enquete_datas', 'enquete_votantes', 'enquete_votos', 'avisos'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t); EXECUTE format('CREATE POLICY so_a_turma ON %I TO bora_app USING (turma_id = nullif(current_setting(''bora.turma'', true), '''')::uuid)', t); END LOOP; END $$;

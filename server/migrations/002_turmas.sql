-- O grupo vira turma, e a pessoa passa a ser também o vínculo de uma conta com a turma.
ALTER TABLE usuarios ADD COLUMN dono_servidor boolean NOT NULL DEFAULT false;
ALTER TABLE usuarios ADD COLUMN organizador boolean NOT NULL DEFAULT false;
UPDATE usuarios SET dono_servidor = true WHERE id = (SELECT id FROM usuarios ORDER BY criado_em, id LIMIT 1);
CREATE UNIQUE INDEX um_dono_servidor ON usuarios (dono_servidor) WHERE dono_servidor;

ALTER TABLE grupos RENAME TO turmas;
ALTER TABLE turmas RENAME COLUMN dono_id TO criador_id;
ALTER TABLE pessoas RENAME COLUMN grupo_id TO turma_id;
ALTER TABLE boloes RENAME COLUMN grupo_id TO turma_id;

ALTER TABLE pessoas ADD COLUMN usuario_id uuid REFERENCES usuarios ON DELETE SET NULL;
ALTER TABLE pessoas ADD COLUMN papel text NOT NULL DEFAULT 'membro' CHECK (papel IN ('admin', 'membro'));
-- O organizador que já era contato, com o mesmo e-mail, não é duplicado.
UPDATE pessoas p SET usuario_id = u.id, papel = 'admin' FROM turmas t JOIN usuarios u ON u.id = t.criador_id
  WHERE p.id = (SELECT x.id FROM pessoas x WHERE x.turma_id = t.id AND lower(x.email) = u.email ORDER BY x.criado_em, x.id LIMIT 1);
-- Os demais entram inativos, para não aparecerem sozinhos no próximo bolão.
INSERT INTO pessoas (turma_id, nome, email, ativo, usuario_id, papel)
  SELECT t.id, u.nome, u.email, false, u.id, 'admin' FROM turmas t JOIN usuarios u ON u.id = t.criador_id
  WHERE NOT EXISTS (SELECT 1 FROM pessoas p WHERE p.turma_id = t.id AND p.usuario_id = u.id);
ALTER TABLE pessoas ADD UNIQUE (turma_id, usuario_id);
ALTER TABLE pessoas ADD UNIQUE (turma_id, id);
CREATE INDEX ON pessoas (usuario_id);

ALTER TABLE boloes ADD COLUMN organizador_id uuid REFERENCES usuarios ON DELETE SET NULL;
UPDATE boloes b SET organizador_id = t.criador_id FROM turmas t WHERE t.id = b.turma_id;
-- Chave própria do bolão. Vazia, vale a da turma.
ALTER TABLE boloes ADD COLUMN pix_tipo text;
ALTER TABLE boloes ADD COLUMN pix_chave text;
ALTER TABLE boloes ADD COLUMN pix_titular text NOT NULL DEFAULT '';
ALTER TABLE boloes ADD COLUMN pix_cidade text NOT NULL DEFAULT '';
ALTER TABLE boloes ADD UNIQUE (turma_id, id);

-- Toda tabela de turma carrega a turma. O valor padrão vem da transação aberta por db.turma().
ALTER TABLE participacoes ADD COLUMN turma_id uuid DEFAULT nullif(current_setting('bora.turma', true), '')::uuid;
ALTER TABLE jogos ADD COLUMN turma_id uuid DEFAULT nullif(current_setting('bora.turma', true), '')::uuid;
ALTER TABLE arquivos ADD COLUMN turma_id uuid DEFAULT nullif(current_setting('bora.turma', true), '')::uuid;
ALTER TABLE historico ADD COLUMN turma_id uuid DEFAULT nullif(current_setting('bora.turma', true), '')::uuid;
UPDATE participacoes x SET turma_id = b.turma_id FROM boloes b WHERE b.id = x.bolao_id;
UPDATE jogos x SET turma_id = b.turma_id FROM boloes b WHERE b.id = x.bolao_id;
UPDATE arquivos x SET turma_id = b.turma_id FROM boloes b WHERE b.id = x.bolao_id;
UPDATE historico x SET turma_id = b.turma_id FROM boloes b WHERE b.id = x.bolao_id;
ALTER TABLE participacoes ALTER COLUMN turma_id SET NOT NULL;
ALTER TABLE jogos ALTER COLUMN turma_id SET NOT NULL;
ALTER TABLE arquivos ALTER COLUMN turma_id SET NOT NULL;
ALTER TABLE historico ALTER COLUMN turma_id SET NOT NULL;
-- As ligações incluem a turma: nada aponta para dados de outra.
ALTER TABLE participacoes ADD UNIQUE (turma_id, id);
ALTER TABLE participacoes ADD FOREIGN KEY (turma_id, bolao_id) REFERENCES boloes (turma_id, id) ON DELETE CASCADE;
ALTER TABLE participacoes ADD FOREIGN KEY (turma_id, pessoa_id) REFERENCES pessoas (turma_id, id);
ALTER TABLE jogos ADD FOREIGN KEY (turma_id, bolao_id) REFERENCES boloes (turma_id, id) ON DELETE CASCADE;
ALTER TABLE arquivos ADD FOREIGN KEY (turma_id, bolao_id) REFERENCES boloes (turma_id, id) ON DELETE CASCADE;
ALTER TABLE arquivos ADD FOREIGN KEY (turma_id, participacao_id) REFERENCES participacoes (turma_id, id) ON DELETE CASCADE;
ALTER TABLE historico ADD FOREIGN KEY (turma_id, bolao_id) REFERENCES boloes (turma_id, id) ON DELETE CASCADE;

CREATE TABLE convites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL DEFAULT nullif(current_setting('bora.turma', true), '')::uuid REFERENCES turmas ON DELETE CASCADE,
  -- Preenchida, o convite é só desta pessoa e vale uma vez.
  pessoa_id uuid,
  token_hash text NOT NULL UNIQUE,
  convidado_por text NOT NULL,
  expira_em timestamptz NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (turma_id, pessoa_id) REFERENCES pessoas (turma_id, id) ON DELETE CASCADE
);
CREATE INDEX ON convites (turma_id);

CREATE TABLE links_senha (
  token_hash text PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);

-- Papel sem login. db.turma() assume este papel, e o banco só mostra as linhas da turma aberta.
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bora_app') THEN CREATE ROLE bora_app NOLOGIN; END IF; EXECUTE format('GRANT bora_app TO %I', current_user); END $$;
DO $$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %I TO bora_app', current_schema()); END $$;
GRANT SELECT, UPDATE, DELETE ON turmas TO bora_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON pessoas, boloes, participacoes, jogos, arquivos, convites TO bora_app;
-- O histórico só cresce, também para o banco.
GRANT SELECT, INSERT ON historico TO bora_app;
ALTER TABLE turmas ENABLE ROW LEVEL SECURITY;
ALTER TABLE pessoas ENABLE ROW LEVEL SECURITY;
ALTER TABLE boloes ENABLE ROW LEVEL SECURITY;
ALTER TABLE participacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE jogos ENABLE ROW LEVEL SECURITY;
ALTER TABLE arquivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE historico ENABLE ROW LEVEL SECURITY;
ALTER TABLE convites ENABLE ROW LEVEL SECURITY;
CREATE POLICY so_a_turma ON turmas TO bora_app USING (id = nullif(current_setting('bora.turma', true), '')::uuid);
CREATE POLICY so_a_turma ON pessoas TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);
CREATE POLICY so_a_turma ON boloes TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);
CREATE POLICY so_a_turma ON participacoes TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);
CREATE POLICY so_a_turma ON jogos TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);
CREATE POLICY so_a_turma ON arquivos TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);
CREATE POLICY so_a_turma ON historico TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);
CREATE POLICY so_a_turma ON convites TO bora_app USING (turma_id = nullif(current_setting('bora.turma', true), '')::uuid);

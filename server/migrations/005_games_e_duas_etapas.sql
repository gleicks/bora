-- Verificação em duas etapas, opcional. O segredo fica cifrado, e só vale depois de confirmado com um código.
ALTER TABLE usuarios ADD COLUMN totp_segredo text;
ALTER TABLE usuarios ADD COLUMN totp_ativo_em timestamptz;
-- Último intervalo aceito: o mesmo código não entra duas vezes.
ALTER TABLE usuarios ADD COLUMN totp_passo bigint NOT NULL DEFAULT 0;
ALTER TABLE usuarios ADD COLUMN totp_erros integer NOT NULL DEFAULT 0;
ALTER TABLE usuarios ADD COLUMN totp_ate timestamptz;
ALTER TABLE usuarios ADD CHECK (totp_ativo_em IS NULL OR totp_segredo IS NOT NULL);

-- Para quem ficou sem o celular. Cada um vale uma vez, e só a conferência fica guardada.
CREATE TABLE codigos_reserva (
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  codigo_hash text NOT NULL,
  PRIMARY KEY (usuario_id, codigo_hash)
);
-- Quem já acertou a senha, ou veio do Google, e ainda precisa do código.
CREATE TABLE entradas_pendentes (
  token_hash text PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES usuarios ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);
CREATE INDEX ON sessoes (usuario_id);

-- O módulo RPG virou Games. O que já existe continua sendo RPG. A lista de jogos fica em shared/jogos.ts.
ALTER TABLE campanhas ADD COLUMN jogo text NOT NULL DEFAULT 'rpg';
ALTER TABLE eventos DROP CONSTRAINT eventos_modulo_check;
ALTER TABLE eventos DROP CONSTRAINT eventos_check1;
UPDATE eventos SET modulo = 'jogo' WHERE modulo = 'rpg';
ALTER TABLE eventos ADD CHECK (modulo IN ('churrasco', 'almoco', 'amigo', 'festa', 'vaquinha', 'jogo'));
ALTER TABLE eventos ADD CHECK ((modulo = 'jogo') = (campanha_id IS NOT NULL));

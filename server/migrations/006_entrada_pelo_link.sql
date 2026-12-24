-- Aceitar quem não é da turma pelo link geral. Nulo é quem ainda não decidiu: o que já existia continua fechado.
ALTER TABLE boloes ADD COLUMN aceita_de_fora boolean;
ALTER TABLE eventos ADD COLUMN aceita_de_fora boolean;
ALTER TABLE campanhas ADD COLUMN aceita_de_fora boolean;
-- Link geral do jogo. O de cada data some quando a regra muda e as datas são refeitas.
ALTER TABLE campanhas ADD COLUMN token text UNIQUE;

-- Quem se cadastrou pelo link e só participa daquele evento. Fica inativo, então não entra nos próximos.
ALTER TABLE pessoas ADD COLUMN pelo_link boolean NOT NULL DEFAULT false;
-- Conta que pediu para entrar na turma no lugar deste cadastro.
ALTER TABLE pessoas ADD COLUMN pediu_id uuid REFERENCES usuarios ON DELETE SET NULL;
ALTER TABLE pessoas ADD UNIQUE (turma_id, pediu_id);
CREATE INDEX ON pessoas (pediu_id);

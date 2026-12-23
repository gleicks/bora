-- Quem se cadastra pela tela de entrada espera o dono do servidor aprovar. As contas que já existem continuam valendo.
ALTER TABLE usuarios ADD COLUMN aprovado boolean NOT NULL DEFAULT true;
-- Identificador fixo da conta Google. O e-mail pode mudar, este não.
ALTER TABLE usuarios ADD COLUMN google_sub text UNIQUE;
-- Quem entra só pelo Google não tem senha.
ALTER TABLE usuarios ALTER COLUMN senha_hash DROP NOT NULL;
ALTER TABLE usuarios ADD CHECK (senha_hash IS NOT NULL OR google_sub IS NOT NULL);

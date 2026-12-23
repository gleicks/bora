import type { FastifyInstance } from 'fastify';
import { IDS_LOTERIAS, LOTERIAS, precoJogo, validarJogo, validarSorteio, type JogoEntrada, type LoteriaId } from '../shared/loterias.ts';
import { enviarArquivo, gravarArquivo } from './arquivos.ts';
import { exigirLogin, novoToken } from './auth.ts';
import { carregarBolao, nomePublico, registrar, type Resultado } from './boloes.ts';
import type { BuscarCaixa } from './caixa.ts';
import type { Banco, Consulta, Linha } from './db.ts';
import { Aviso, naoEncontrado, validar } from './erros.ts';
import { grupoDoUsuario, idUuid } from './rotas-grupos.ts';

const texto = (max: number, minLength = 0) => ({ type: 'string', maxLength: max, minLength });
const inteiro = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum });
const uuid = { type: 'string', format: 'uuid' };
const dataHora = { type: 'string', format: 'date-time' };

interface CorpoBolao {
  titulo: string; loteria: LoteriaId; concurso?: number | null; sorteioEm: string; pagarAte: string;
  valorCota: number; outrosCustos?: number; recado?: string; incluirTodos?: boolean;
}
const camposBolao = {
  type: 'object', required: ['titulo', 'loteria', 'sorteioEm', 'pagarAte', 'valorCota'], additionalProperties: false,
  properties: {
    titulo: texto(80, 1), loteria: { enum: IDS_LOTERIAS }, concurso: { ...inteiro(1, 99999), nullable: true },
    sorteioEm: dataHora, pagarAte: dataHora, valorCota: inteiro(100, 10_000_000), outrosCustos: inteiro(0, 100_000_000),
    recado: texto(1000), incluirTodos: { type: 'boolean' },
  },
};
type Id = { Params: { id: string } };

const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const quando = (d: Date | string) => new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const ORIGEM: Record<Resultado['fonte'], string> = { caixa: ', consultado na Caixa', aberta: ', consultado na API aberta Loterias Caixa', manual: ', digitado à mão' };
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

export async function rotasBoloes(app: FastifyInstance, { db, buscar }: { db: Banco; buscar: BuscarCaixa }) {
  app.addHook('preHandler', exigirLogin(db));

  /** Trava o bolão durante a alteração, para duas telas abertas não se atropelarem. */
  async function travar(q: Consulta, id: string, usuarioId: string, exigido?: string[]): Promise<Linha> {
    const [b] = await q(`SELECT b.* FROM boloes b JOIN grupos g ON g.id = b.grupo_id
      WHERE b.id = $1 AND g.dono_id = $2 FOR UPDATE OF b`, [id, usuarioId]);
    if (!b) throw naoEncontrado('Bolão');
    if (exigido && !exigido.includes(b.status)) {
      throw new Aviso(b.status === 'aberto'
        ? 'Feche o bolão antes de fazer isso.'
        : `Este bolão está ${b.status}. Os dados dele não podem mais ser alterados assim.`, 409);
    }
    return b;
  }
  const jaSorteou = (b: Linha) => new Date(b.sorteio_em).getTime() <= Date.now();
  /** Texto do histórico que denuncia o que foi feito quando o resultado já podia ser conhecido. */
  const marcaTardia = (b: Linha) => (jaSorteou(b) ? ', depois do horário do sorteio' : '');
  const exigirDatas = (c: CorpoBolao) => {
    if (new Date(c.pagarAte) > new Date(c.sorteioEm)) throw new Aviso('O prazo de pagamento precisa terminar antes do sorteio.');
  };
  async function completo(id: string) {
    const b = await carregarBolao(db.q, id);
    if (!b) throw naoEncontrado('Bolão');
    return b;
  }

  const params = { type: 'object', properties: { loteria: { enum: IDS_LOTERIAS }, concurso: { type: 'string', pattern: '^[1-9][0-9]{0,4}$' } } };

  /** Último resultado de cada loteria. Quem não respondeu vem como null, sem derrubar as outras. */
  app.get('/api/loterias', () => Promise.all(IDS_LOTERIAS.map(async (loteria) => ({ loteria, resultado: await buscar(LOTERIAS[loteria]) }))));

  app.get<{ Params: { loteria: LoteriaId } }>('/api/loterias/:loteria/proximo', { schema: { params } },
    async (req) => ({ proximo: (await buscar(LOTERIAS[req.params.loteria]))?.proximo ?? null }));

  const umResultado = async (loteria: LoteriaId, concurso?: number) => {
    const resultado = await buscar(LOTERIAS[loteria], concurso);
    if (!resultado) throw new Aviso(concurso ? `Não encontramos o concurso ${concurso} da ${LOTERIAS[loteria].nome}. Confira o número ou tente mais tarde.` : 'As fontes de resultado não responderam. Tente de novo em instantes.', concurso ? 404 : 503);
    return resultado;
  };
  app.get<{ Params: { loteria: LoteriaId } }>('/api/loterias/:loteria/resultado', { schema: { params } }, (req) => umResultado(req.params.loteria));
  app.get<{ Params: { loteria: LoteriaId; concurso: string } }>('/api/loterias/:loteria/resultado/:concurso', { schema: { params } },
    (req) => umResultado(req.params.loteria, Number(req.params.concurso)));

  app.post<{ Params: { id: string }; Body: CorpoBolao }>('/api/grupos/:id/boloes', { schema: { params: idUuid, body: camposBolao } }, async (req) => {
    const c = req.body;
    exigirDatas(c);
    return db.tx(async (q) => {
      await grupoDoUsuario(q, req.params.id, req.usuario.id);
      const [b] = await q(`INSERT INTO boloes (grupo_id, token, titulo, loteria, concurso, sorteio_em, pagar_ate, valor_cota, outros_custos, recado)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [req.params.id, novoToken(), c.titulo.trim(), c.loteria, c.concurso ?? null, c.sorteioEm, c.pagarAte, c.valorCota, c.outrosCustos ?? 0, c.recado?.trim() ?? '']);
      await registrar(q, b!.id, req.usuario.nome, `Criou o bolão com cota de ${reais(c.valorCota)}.`);
      if (c.incluirTodos) {
        const pessoas = await q('SELECT id FROM pessoas WHERE grupo_id = $1 AND ativo', [req.params.id]);
        for (const p of pessoas) await q('INSERT INTO participacoes (bolao_id, pessoa_id, token, cotas) VALUES ($1, $2, $3, 1)', [b!.id, p.id, novoToken()]);
        if (pessoas.length) await registrar(q, b!.id, req.usuario.nome, `Incluiu ${plural(pessoas.length, 'participante', 'participantes')} com 1 cota cada.`);
      }
      return { id: b!.id };
    });
  });

  app.get<Id>('/api/boloes/:id', { schema: { params: idUuid } }, async (req) => {
    const [dono] = await db.q('SELECT 1 FROM boloes b JOIN grupos g ON g.id = b.grupo_id WHERE b.id = $1 AND g.dono_id = $2', [req.params.id, req.usuario.id]);
    if (!dono) throw naoEncontrado('Bolão');
    return completo(req.params.id);
  });

  app.put<Id & { Body: CorpoBolao }>('/api/boloes/:id', { schema: { params: idUuid, body: camposBolao } }, async (req) => {
    const c = req.body;
    exigirDatas(c);
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['aberto']);
      // Mudar a data para o futuro destravaria jogos e fotos já registrados.
      if (jaSorteou(b) && (+new Date(c.sorteioEm) !== +new Date(b.sorteio_em) || c.loteria !== b.loteria || (c.concurso ?? null) !== b.concurso)) {
        throw new Aviso('O sorteio já aconteceu. Data, loteria e concurso não podem mais mudar.', 409);
      }
      const mudancas: string[] = [];
      if (c.titulo.trim() !== b.titulo) mudancas.push(`nome para "${c.titulo.trim()}"`);
      if (c.loteria !== b.loteria) {
        if ((await q('SELECT 1 FROM jogos WHERE bolao_id = $1 LIMIT 1', [b.id])).length) throw new Aviso('Remova os jogos antes de trocar a loteria.', 409);
        mudancas.push(`loteria para ${LOTERIAS[c.loteria].nome}`);
      }
      if ((c.concurso ?? null) !== b.concurso) mudancas.push(`concurso para ${c.concurso ?? 'a definir'}`);
      if (+new Date(c.sorteioEm) !== +new Date(b.sorteio_em)) mudancas.push(`sorteio de ${quando(b.sorteio_em)} para ${quando(c.sorteioEm)}`);
      if (+new Date(c.pagarAte) !== +new Date(b.pagar_ate)) mudancas.push(`prazo de pagamento para ${quando(c.pagarAte)}`);
      if (c.valorCota !== b.valor_cota) {
        if ((await q(`SELECT 1 FROM participacoes WHERE bolao_id = $1 AND pagamento <> 'pendente' LIMIT 1`, [b.id])).length) {
          throw new Aviso('Já existem pagamentos com o valor atual da cota. Para mudar o valor, desfaça esses pagamentos primeiro.', 409);
        }
        mudancas.push(`cota de ${reais(b.valor_cota)} para ${reais(c.valorCota)}`);
      }
      if ((c.outrosCustos ?? 0) !== b.outros_custos) mudancas.push(`outros custos para ${reais(c.outrosCustos ?? 0)}`);
      const recado = c.recado?.trim() ?? '';
      if (recado !== b.recado) mudancas.push(recado ? `recado para "${recado}"` : 'recado, que foi apagado');
      await q(`UPDATE boloes SET titulo = $2, loteria = $3, concurso = $4, sorteio_em = $5, pagar_ate = $6, valor_cota = $7, outros_custos = $8, recado = $9 WHERE id = $1`,
        [b.id, c.titulo.trim(), c.loteria, c.concurso ?? null, c.sorteioEm, c.pagarAte, c.valorCota, c.outrosCustos ?? 0, recado]);
      if (mudancas.length) await registrar(q, b.id, req.usuario.nome, `Alterou ${mudancas.join('; ')}.`);
    });
    return completo(req.params.id);
  });

  app.delete<Id>('/api/boloes/:id', { schema: { params: idUuid } }, async (req) => {
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id);
      // Pagamento desfeito também conta: quem pagou precisa continuar vendo o registro.
      const [uso] = await q(`SELECT 1 FROM participacoes WHERE bolao_id = $1 AND pagamento <> 'pendente'
        UNION ALL SELECT 1 FROM arquivos WHERE bolao_id = $1
        UNION ALL SELECT 1 FROM historico WHERE bolao_id = $1 AND (texto LIKE 'Confirmou o pagamento%' OR texto LIKE 'Fechou o bolão%') LIMIT 1`, [b.id]);
      if (uso || b.status !== 'aberto') throw new Aviso('Este bolão já teve pagamentos ou foi fechado. Cancele em vez de excluir, para o registro continuar disponível.', 409);
      await q('DELETE FROM boloes WHERE id = $1', [b.id]);
    });
    return { ok: true };
  });

  app.post<Id>('/api/boloes/:id/fechar', { schema: { params: idUuid } }, async (req) => {
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['aberto']);
      const ps = await q('SELECT pa.pagamento, pa.cotas, pe.nome FROM participacoes pa JOIN pessoas pe ON pe.id = pa.pessoa_id WHERE pa.bolao_id = $1', [b.id]);
      const [j] = await q('SELECT count(*) AS n FROM jogos WHERE bolao_id = $1', [b.id]);
      const emAnalise = ps.filter((p) => p.pagamento === 'em_analise');
      const pagos = ps.filter((p) => p.pagamento === 'pago');
      const fora = ps.filter((p) => p.pagamento === 'pendente');
      if (!j!.n) throw new Aviso('Registre pelo menos um jogo antes de fechar.', 409);
      if (emAnalise.length) throw new Aviso(`Confira antes ${emAnalise.length === 1 ? 'o comprovante' : 'os comprovantes'} de ${emAnalise.map((p) => p.nome).join(', ')}.`, 409);
      if (!pagos.length) throw new Aviso('Nenhum pagamento foi confirmado ainda.', 409);
      await q(`UPDATE boloes SET status = 'fechado' WHERE id = $1`, [b.id]);
      const cotas = pagos.reduce((t, p) => t + p.cotas, 0);
      await registrar(q, b.id, req.usuario.nome,
        `Fechou o bolão com ${plural(cotas, 'cota paga', 'cotas pagas')} e ${plural(j!.n, 'jogo', 'jogos')}.` +
        (fora.length ? ` Ficaram fora por falta de pagamento: ${fora.map((p) => nomePublico(p.nome)).join(', ')}.` : ''));
    });
    return completo(req.params.id);
  });

  app.post<Id & { Body: { motivo: string } }>('/api/boloes/:id/reabrir', {
    schema: { params: idUuid, body: { type: 'object', required: ['motivo'], properties: { motivo: texto(200, 3) } } },
  }, async (req) => {
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['fechado']);
      if (jaSorteou(b)) throw new Aviso('O sorteio já aconteceu. Um bolão fechado não pode ser reaberto depois dele.', 409);
      await q(`UPDATE boloes SET status = 'aberto' WHERE id = $1`, [b.id]);
      await registrar(q, b.id, req.usuario.nome, `Reabriu o bolão. Motivo: ${req.body.motivo.trim()}`);
    });
    return completo(req.params.id);
  });

  app.post<Id & { Body: { motivo: string } }>('/api/boloes/:id/cancelar', {
    schema: { params: idUuid, body: { type: 'object', required: ['motivo'], properties: { motivo: texto(200, 3) } } },
  }, async (req) => {
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['aberto', 'fechado']);
      await q(`UPDATE boloes SET status = 'cancelado' WHERE id = $1`, [b.id]);
      await registrar(q, b.id, req.usuario.nome, `Cancelou o bolão. Motivo: ${req.body.motivo.trim()}`);
    });
    return completo(req.params.id);
  });

  // Participantes e pagamentos

  app.post<Id & { Body: { pessoaIds: string[]; cotas: number } }>('/api/boloes/:id/participacoes', {
    schema: {
      params: idUuid,
      body: { type: 'object', required: ['pessoaIds', 'cotas'], properties: { pessoaIds: { type: 'array', minItems: 1, maxItems: 300, uniqueItems: true, items: uuid }, cotas: inteiro(1, 1000) } },
    },
  }, async (req) => {
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['aberto']);
      if (jaSorteou(b)) throw new Aviso('O sorteio já aconteceu. Ninguém mais pode entrar neste bolão.', 409);
      const pessoas = await q(`SELECT id, nome FROM pessoas WHERE grupo_id = $1 AND id = ANY($2::uuid[])
        AND id NOT IN (SELECT pessoa_id FROM participacoes WHERE bolao_id = $3)`, [b.grupo_id, req.body.pessoaIds, b.id]);
      if (!pessoas.length) throw new Aviso('Estas pessoas já estão no bolão.', 409);
      for (const p of pessoas) await q('INSERT INTO participacoes (bolao_id, pessoa_id, token, cotas) VALUES ($1, $2, $3, $4)', [b.id, p.id, novoToken(), req.body.cotas]);
      await registrar(q, b.id, req.usuario.nome, `Incluiu ${pessoas.map((p) => nomePublico(p.nome)).join(', ')} com ${plural(req.body.cotas, 'cota', 'cotas')}${pessoas.length > 1 ? ' cada' : ''}.`);
    });
    return completo(req.params.id);
  });

  async function participacao(q: Consulta, id: string, usuarioId: string, exigido: string[]) {
    const [ref] = await q('SELECT bolao_id FROM participacoes WHERE id = $1', [id]);
    if (!ref) throw naoEncontrado('Participante');
    const bolao = await travar(q, ref.bolao_id, usuarioId, exigido);
    const [p] = await q('SELECT pa.*, pe.nome FROM participacoes pa JOIN pessoas pe ON pe.id = pa.pessoa_id WHERE pa.id = $1', [id]);
    if (!p) throw naoEncontrado('Participante');
    return { bolao, p, nome: nomePublico(p.nome) };
  }

  app.put<Id & { Body: { cotas: number } }>('/api/participacoes/:id', {
    schema: { params: idUuid, body: { type: 'object', required: ['cotas'], properties: { cotas: inteiro(1, 1000) } } },
  }, async (req) => {
    const bolaoId = await db.tx(async (q) => {
      const { bolao, p, nome } = await participacao(q, req.params.id, req.usuario.id, ['aberto']);
      if (p.pagamento !== 'pendente') throw new Aviso('O pagamento desta pessoa já foi enviado. Desfaça o pagamento para mudar as cotas.', 409);
      if (jaSorteou(bolao)) throw new Aviso('O sorteio já aconteceu. As cotas não podem mais mudar.', 409);
      if (p.cotas !== req.body.cotas) {
        await q('UPDATE participacoes SET cotas = $2 WHERE id = $1', [p.id, req.body.cotas]);
        await registrar(q, bolao.id, req.usuario.nome, `Mudou ${nome} de ${p.cotas} para ${plural(req.body.cotas, 'cota', 'cotas')}.`);
      }
      return bolao.id;
    });
    return completo(bolaoId);
  });

  app.delete<Id>('/api/participacoes/:id', { schema: { params: idUuid } }, async (req) => {
    const bolaoId = await db.tx(async (q) => {
      const { bolao, p, nome } = await participacao(q, req.params.id, req.usuario.id, ['aberto']);
      if (p.pagamento !== 'pendente') throw new Aviso('Esta pessoa já enviou pagamento. Desfaça o pagamento antes de remover.', 409);
      await q('DELETE FROM participacoes WHERE id = $1', [p.id]);
      await registrar(q, bolao.id, req.usuario.nome, `Removeu ${nome} do bolão.`);
      return bolao.id;
    });
    return completo(bolaoId);
  });

  app.post<Id & { Body: { acao: 'confirmar' | 'recusar' | 'desfazer'; motivo?: string } }>('/api/participacoes/:id/pagamento', {
    schema: { params: idUuid, body: { type: 'object', required: ['acao'], properties: { acao: { enum: ['confirmar', 'recusar', 'desfazer'] }, motivo: texto(200) } } },
  }, async (req) => {
    const { acao } = req.body;
    const motivo = req.body.motivo?.trim() ?? '';
    const bolaoId = await db.tx(async (q) => {
      const { bolao, p, nome } = await participacao(q, req.params.id, req.usuario.id, ['aberto']);
      const valor = reais(p.cotas * bolao.valor_cota);
      if (acao === 'confirmar') {
        if (p.pagamento === 'pago') return bolao.id;
        await q(`UPDATE participacoes SET pagamento = 'pago', pago_em = now(), motivo_recusa = '' WHERE id = $1`, [p.id]);
        await registrar(q, bolao.id, req.usuario.nome, `Confirmou o pagamento de ${nome}, ${valor}${marcaTardia(bolao)}.`);
      } else if (acao === 'recusar') {
        if (p.pagamento !== 'em_analise') throw new Aviso('Não há comprovante aguardando conferência.', 409);
        if (!motivo) throw new Aviso('Escreva o motivo, para a pessoa saber o que corrigir.');
        await q(`UPDATE participacoes SET pagamento = 'pendente', motivo_recusa = $2 WHERE id = $1`, [p.id, motivo]);
        await registrar(q, bolao.id, req.usuario.nome, `Pediu um novo comprovante a ${nome}.`);
      } else {
        if (p.pagamento !== 'pago') throw new Aviso('Este pagamento não está confirmado.', 409);
        await q(`UPDATE participacoes SET pagamento = 'pendente', pago_em = NULL WHERE id = $1`, [p.id]);
        await registrar(q, bolao.id, req.usuario.nome, `Desfez a confirmação do pagamento de ${nome}, ${valor}.`);
      }
      return bolao.id;
    });
    return completo(bolaoId);
  });

  app.post<Id>('/api/participacoes/:id/comprovante', { schema: { params: idUuid } }, async (req) => {
    const bolaoId = await db.tx(async (q) => {
      const { bolao, p, nome } = await participacao(q, req.params.id, req.usuario.id, ['aberto', 'fechado']);
      if (bolao.status === 'fechado' && p.pagamento !== 'pago') throw new Aviso('O bolão está fechado e esta pessoa ficou fora dele.', 409);
      await gravarArquivo(q, { bolaoId: bolao.id, participacaoId: p.id, corpo: req.body });
      if (p.pagamento === 'pendente') await q(`UPDATE participacoes SET pagamento = 'em_analise', motivo_recusa = '' WHERE id = $1`, [p.id]);
      await registrar(q, bolao.id, req.usuario.nome, `Anexou um comprovante de ${nome}${marcaTardia(bolao)}.`);
      return bolao.id;
    });
    return completo(bolaoId);
  });

  app.post<Id & { Body: { pago: boolean } }>('/api/participacoes/:id/premio', {
    schema: { params: idUuid, body: { type: 'object', required: ['pago'], properties: { pago: { type: 'boolean' } } } },
  }, async (req) => {
    const bolaoId = await db.tx(async (q) => {
      const { bolao, p, nome } = await participacao(q, req.params.id, req.usuario.id, ['apurado']);
      if (p.pagamento !== 'pago' || !bolao.premio) throw new Aviso('Não há prêmio a pagar para esta pessoa.', 409);
      if (req.body.pago !== Boolean(p.premio_pago_em)) {
        await q(`UPDATE participacoes SET premio_pago_em = ${req.body.pago ? 'now()' : 'NULL'} WHERE id = $1`, [p.id]);
        await registrar(q, bolao.id, req.usuario.nome, req.body.pago ? `Marcou o prêmio de ${nome} como pago.` : `Desfez o registro de prêmio pago a ${nome}.`);
      }
      return bolao.id;
    });
    return completo(bolaoId);
  });

  // Jogos e bilhetes

  app.post<Id & { Body: { jogos: JogoEntrada[] } }>('/api/boloes/:id/jogos', {
    schema: {
      params: idUuid,
      body: {
        type: 'object', required: ['jogos'],
        properties: {
          jogos: {
            type: 'array', minItems: 1, maxItems: 200,
            items: { type: 'object', required: ['dezenas'], properties: { dezenas: { type: 'array', maxItems: 50, items: { type: 'integer' } }, extra: { ...texto(60), nullable: true } } },
          },
        },
      },
    },
  }, async (req) => {
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['aberto']);
      const l = LOTERIAS[b.loteria as LoteriaId];
      const depois = jaSorteou(b);
      for (const [i, entrada] of req.body.jogos.entries()) {
        const jogo = validar(() => {
          try {
            return validarJogo(l, entrada);
          } catch (e) {
            throw req.body.jogos.length > 1 ? new Error(`Jogo ${i + 1}: ${(e as Error).message}`) : e;
          }
        });
        await q('INSERT INTO jogos (bolao_id, dezenas, extra, preco, apos_sorteio) VALUES ($1, $2, $3, $4, $5)',
          [b.id, jogo.dezenas, jogo.extra, precoJogo(l, jogo.dezenas.length, jogo.extra), depois]);
      }
      await registrar(q, b.id, req.usuario.nome, `Registrou ${plural(req.body.jogos.length, 'jogo', 'jogos')}${depois ? ', depois do horário do sorteio' : ''}.`);
    });
    return completo(req.params.id);
  });

  app.delete<Id>('/api/jogos/:id', { schema: { params: idUuid } }, async (req) => {
    const bolaoId = await db.tx(async (q) => {
      const [j] = await q('SELECT * FROM jogos WHERE id = $1', [req.params.id]);
      if (!j) throw naoEncontrado('Jogo');
      const b = await travar(q, j.bolao_id, req.usuario.id, ['aberto']);
      if (jaSorteou(b)) throw new Aviso('O sorteio já aconteceu. Os jogos registrados não podem ser removidos.', 409);
      await q('DELETE FROM jogos WHERE id = $1', [j.id]);
      await registrar(q, b.id, req.usuario.nome, `Removeu o jogo ${j.dezenas.join(' ')}.`);
      return b.id;
    });
    return completo(bolaoId);
  });

  app.post<Id>('/api/boloes/:id/bilhetes', { schema: { params: idUuid } }, async (req) => {
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['aberto', 'fechado', 'apurado']);
      const [n] = await q('SELECT count(*) AS n FROM arquivos WHERE bolao_id = $1 AND participacao_id IS NULL', [b.id]);
      if (n!.n >= 40) throw new Aviso('Este bolão já tem 40 fotos de bilhete, que é o limite.', 409);
      const depois = jaSorteou(b);
      await gravarArquivo(q, { bolaoId: b.id, corpo: req.body, aposSorteio: depois });
      await registrar(q, b.id, req.usuario.nome, `Publicou uma foto do bilhete oficial${depois ? ', depois do horário do sorteio' : ''}.`);
    });
    return completo(req.params.id);
  });

  app.get<Id>('/api/arquivos/:id', { schema: { params: idUuid } }, async (req, reply) => {
    const [a] = await db.q(`SELECT a.mime, a.conteudo FROM arquivos a JOIN boloes b ON b.id = a.bolao_id JOIN grupos g ON g.id = b.grupo_id
      WHERE a.id = $1 AND g.dono_id = $2`, [req.params.id, req.usuario.id]);
    return enviarArquivo(reply, a as any);
  });

  app.delete<Id>('/api/arquivos/:id', { schema: { params: idUuid } }, async (req) => {
    const bolaoId = await db.tx(async (q) => {
      const [a] = await q('SELECT id, bolao_id FROM arquivos WHERE id = $1 AND participacao_id IS NULL', [req.params.id]);
      if (!a) throw naoEncontrado('Arquivo');
      const b = await travar(q, a.bolao_id, req.usuario.id, ['aberto']);
      if (jaSorteou(b)) throw new Aviso('O sorteio já aconteceu. As fotos publicadas não podem ser removidas.', 409);
      await q('DELETE FROM arquivos WHERE id = $1', [a.id]);
      await registrar(q, b.id, req.usuario.nome, 'Removeu uma foto do bilhete oficial.');
      return b.id;
    });
    return completo(bolaoId);
  });

  // Resultado e prêmio

  app.post<Id & { Body: { origem: 'caixa' | 'manual'; dezenas?: number[]; dezenas2?: number[] | null; extra?: string | null } }>('/api/boloes/:id/resultado', {
    schema: {
      params: idUuid,
      body: {
        type: 'object', required: ['origem'],
        properties: {
          origem: { enum: ['caixa', 'manual'] },
          dezenas: { type: 'array', maxItems: 20, items: { type: 'integer' } },
          dezenas2: { type: 'array', maxItems: 20, items: { type: 'integer' }, nullable: true },
          extra: { ...texto(60), nullable: true },
        },
      },
    },
  }, async (req) => {
    const c = req.body;
    const [ref] = await db.q('SELECT b.loteria, b.concurso FROM boloes b JOIN grupos g ON g.id = b.grupo_id WHERE b.id = $1 AND g.dono_id = $2', [req.params.id, req.usuario.id]);
    if (!ref) throw naoEncontrado('Bolão');
    const l = LOTERIAS[ref.loteria as LoteriaId];
    let resultado: Resultado;
    if (c.origem === 'caixa') {
      if (!ref.concurso) throw new Aviso('Este bolão não tem o número do concurso. Digite o resultado.');
      const r = await buscar(l, ref.concurso);
      if (!r) throw new Aviso(`O resultado do concurso ${ref.concurso} ainda não está disponível. Tente mais tarde ou digite os números.`, 503);
      resultado = { dezenas: r.dezenas, dezenas2: r.dezenas2, extra: r.extra, rateio: r.rateio, fonte: r.fonte };
    } else {
      resultado = {
        dezenas: validar(() => validarSorteio(l, c.dezenas ?? [])),
        dezenas2: l.sorteios === 2 ? validar(() => validarSorteio(l, c.dezenas2 ?? [])) : null,
        extra: l.extra ? c.extra?.trim() || null : null,
        rateio: [], fonte: 'manual',
      };
    }
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['fechado', 'apurado']);
      if (!jaSorteou(b)) throw new Aviso(`O sorteio é em ${quando(b.sorteio_em)}. O resultado pode ser registrado depois disso.`, 409);
      if ((await q('SELECT 1 FROM participacoes WHERE bolao_id = $1 AND premio_pago_em IS NOT NULL LIMIT 1', [b.id])).length) {
        throw new Aviso('O prêmio já começou a ser pago. O resultado não pode mais mudar.', 409);
      }
      await q(`UPDATE boloes SET status = 'apurado', resultado = $2 WHERE id = $1`, [b.id, JSON.stringify(resultado)]);
      const numeros = [resultado.dezenas, resultado.dezenas2].filter(Boolean).map((d) => d!.join(' ')).join(' e ');
      await registrar(q, b.id, req.usuario.nome, `${b.resultado ? 'Corrigiu' : 'Registrou'} o resultado: ${numeros}${ORIGEM[resultado.fonte]}.`);
    });
    return completo(req.params.id);
  });

  app.post<Id & { Body: { premio: number } }>('/api/boloes/:id/premio', {
    schema: { params: idUuid, body: { type: 'object', required: ['premio'], properties: { premio: inteiro(0, 1_000_000_000_000) } } },
  }, async (req) => {
    await db.tx(async (q) => {
      const b = await travar(q, req.params.id, req.usuario.id, ['apurado']);
      if ((await q('SELECT 1 FROM participacoes WHERE bolao_id = $1 AND premio_pago_em IS NOT NULL LIMIT 1', [b.id])).length) {
        throw new Aviso('O prêmio já começou a ser pago. O valor não pode mais mudar.', 409);
      }
      await q('UPDATE boloes SET premio = $2 WHERE id = $1', [b.id, req.body.premio]);
      await registrar(q, b.id, req.usuario.nome, req.body.premio ? `Informou o prêmio recebido: ${reais(req.body.premio)}.` : 'Informou que o bolão não teve prêmio.');
    });
    return completo(req.params.id);
  });
}

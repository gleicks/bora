import { readFileSync } from 'node:fs';
import { criarApp, type Opcoes } from '../server/app.ts';
import { criarPrimeiroUsuario } from '../server/auth.ts';
import { migrar } from '../server/db.ts';
import { CONTA_DEMO } from '../shared/demo.ts';
import { bancoEmbutido } from './pglite.ts';

/** Um servidor em memória com pessoas, eventos e valores fictícios. As datas são contadas a partir de agora. */
export async function semear(opcoes: Pick<Opcoes, 'google' | 'buscar'> = {}) {
  const db = bancoEmbutido();
  await migrar(db);
  const conta = { nome: 'Marina Alves', ...CONTA_DEMO };
  await criarPrimeiroUsuario(db, conta);
  const app = await criarApp({ db, ...opcoes });

  const login = await app.inject({ method: 'POST', url: '/api/login', payload: { email: conta.email, senha: conta.senha } });
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  async function api(method: 'GET' | 'POST' | 'PUT', url: string, payload?: any, tipo?: string, conta = cookie): Promise<any> {
    const r = await app.inject({ method, url, headers: { cookie: conta, ...(tipo ? { 'content-type': tipo } : {}) }, payload });
    if (r.statusCode !== 200) throw new Error(`${method} ${url}: ${r.body}`);
    return r.json();
  }
  const emHoras = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
  const IMAGEM = readFileSync(new URL('./comprovante.png', import.meta.url));

  const { id: turma } = await api('POST', '/api/turmas', {
    nome: 'Turma do Fim de Ano', descricao: 'Churrascos, bolões, RPG e futsal.',
    pixTipo: 'aleatoria', pixChave: '123e4567-e12b-12d1-a456-426655440000', pixTitular: 'Conta de Exemplo', pixCidade: 'Cambé',
  });
  await api('POST', `/api/turmas/${turma}/pessoas`, {
    pessoas: ['Ana Prado', 'Bruno Teles', 'Carla Nunes', 'Diego Rocha', 'Elisa Moura', 'Fábio Lins', 'Gabi Torres', 'Heitor Dias'].map((nome, i) => ({ nome, telefone: i < 6 ? `43 90000-000${i}` : '' })),
  });

  // Uma segunda conta, para experimentar o lado de quem foi convidado.
  const { pessoas } = await api('GET', `/api/turmas/${turma}`);
  const amiga = { nome: 'Gabi Torres', email: 'gabi@bora.local', senha: 'demonstracao' };
  const convite = await api('POST', `/api/turmas/${turma}/convites`, { pessoaId: pessoas.find((p: any) => p.nome === amiga.nome).id });
  const entrada = await app.inject({ method: 'POST', url: `/api/publico/convite/${convite.token}/conta`, payload: amiga });
  const cookieAmiga = String(entrada.headers['set-cookie']).split(';')[0]!;

  const antesDaVirada = Date.now() < Date.parse('2026-12-30T00:00:00-03:00');
  const datas = antesDaVirada ? { sorteioEm: '2027-01-01T11:00:00-03:00', pagarAte: '2026-12-30T20:00:00-03:00' } : { sorteioEm: emHoras(212), pagarAte: emHoras(172) };
  const virada = await api('POST', `/api/turmas/${turma}/boloes`, {
    titulo: 'Mega da Virada', loteria: 'megasena', concurso: 3100, ...datas, valorCota: 5000, incluirTodos: true,
    recado: 'Saldo e prêmios abaixo de R$ 50 ficam no caixa do próximo bolão.',
  });
  let b = await api('GET', `/api/boloes/${virada.id}`);
  await api('PUT', `/api/participacoes/${b.participacoes[0].id}`, { cotas: 2 });
  for (const p of b.participacoes.slice(0, 4)) await api('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'confirmar' });
  await api('POST', `/api/publico/participacao/${b.participacoes[4].token}/comprovante`, IMAGEM, 'image/png');
  await api('POST', `/api/boloes/${virada.id}/jogos`, { jogos: [
    { dezenas: [4, 11, 23, 35, 42, 56, 58] }, { dezenas: [5, 10, 23, 33, 41, 53] }, { dezenas: [7, 14, 23, 35, 44, 60] }, { dezenas: [4, 10, 17, 27, 37, 53] }, { dezenas: [1, 11, 23, 30, 42, 59] },
  ] });

  const loto = await api('POST', `/api/turmas/${turma}/boloes`, {
    titulo: 'Lotofácil da Independência', loteria: 'lotofacil', sorteioEm: emHoras(24), pagarAte: emHoras(12), valorCota: 2000, incluirTodos: true,
  });
  b = await api('GET', `/api/boloes/${loto.id}`);
  for (const p of b.participacoes.slice(0, 7)) await api('POST', `/api/participacoes/${p.id}/pagamento`, { acao: 'confirmar' });
  await api('POST', `/api/boloes/${loto.id}/jogos`, { jogos: [
    { dezenas: [1, 2, 4, 5, 7, 8, 10, 11, 13, 14, 17, 19, 20, 22, 25] }, { dezenas: [2, 3, 5, 6, 9, 10, 11, 12, 13, 15, 18, 20, 21, 23, 24, 25] },
  ] });
  await api('POST', `/api/boloes/${loto.id}/fechar`);
  await db.q(`UPDATE boloes SET sorteio_em = '2026-09-07T20:00:00-03:00', pagar_ate = '2026-09-06T20:00:00-03:00' WHERE id = $1`, [loto.id]);
  await api('POST', `/api/boloes/${loto.id}/resultado`, { origem: 'manual', dezenas: [1, 2, 4, 5, 7, 8, 10, 11, 13, 14, 17, 20, 21, 23, 24] });
  b = await api('POST', `/api/boloes/${loto.id}/premio`, { premio: 6000 });
  await api('POST', `/api/participacoes/${b.participacoes[0].id}/premio`, { pago: true });

  await api('POST', `/api/turmas/${turma}/boloes`, {
    titulo: 'Quina da firma', loteria: 'quina', sorteioEm: emHoras(76), pagarAte: emHoras(52), valorCota: 1000, incluirTodos: true,
    pixTipo: 'email', pixChave: 'gabi@bora.local', pixTitular: 'Gabi de Exemplo', pixCidade: 'Cambé',
  }, undefined, cookieAmiga);
  const aberto = await api('POST', `/api/turmas/${turma}/convites`, {});

  // Um evento de cada módulo, em momentos diferentes.
  const id = (nome: string): string => pessoas.find((p: any) => p.nome.startsWith(nome)).id;
  const emDias = (d: number, hora: number) => { const x = new Date(Date.now() - 3 * 3600_000 + d * 86_400_000); return new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate(), hora + 3)).toISOString(); };
  async function marcar(corpo: object) {
    const e = await api('POST', `/api/turmas/${turma}/eventos`, { incluirTodos: true, ...corpo });
    const { convidados } = await api('GET', `/api/eventos/${e.id}`);
    const de = (nome: string) => convidados.find((c: any) => c.nome.startsWith(nome));
    return { id: e.id as string, de, falar: (nome: string, caminho: string, corpo: any, tipo?: string) => api('POST', `/api/publico/convidado/${de(nome).token}${caminho}`, corpo, tipo, '') };
  }
  const vai = { resposta: 'vou' };

  const churrasco = await marcar({ modulo: 'churrasco', titulo: 'Churrasco da virada', em: emDias(5, 12), local: 'Chácara do Bruno', recado: 'Tem piscina. Leve toalha.' });
  await churrasco.falar('Ana', '/presenca', { ...vai, adultos: 1, criancas: 2, semAlcool: 1 });
  await churrasco.falar('Bruno', '/presenca', vai);
  await churrasco.falar('Carla', '/presenca', { ...vai, semCarne: 1 });
  await churrasco.falar('Diego', '/presenca', { ...vai, adultos: 1 });
  await churrasco.falar('Elisa', '/presenca', { resposta: 'talvez' });
  await churrasco.falar('Heitor', '/presenca', { resposta: 'nao' });
  let e = await api('POST', `/api/eventos/${churrasco.id}/itens`, { itens: [{ nome: 'Carvão', quantidade: '5 kg' }, { nome: 'Gelo', quantidade: '3 sacos' }, { nome: 'Pão de alho' }, { nome: 'Caixa de som' }] });
  await churrasco.falar('Bruno', `/itens/${e.itens[0].id}`, { assumir: true });
  await churrasco.falar('Diego', `/itens/${e.itens[3].id}`, { assumir: true });
  await churrasco.falar('Bruno', '/despesas', { descricao: 'Carvão', valor: 6490 });

  const almoco = await marcar({ modulo: 'almoco', titulo: 'Almoço de confraternização', em: emDias(3, 13), local: 'Casa da Carla' });
  for (const n of ['Marina', 'Ana', 'Carla', 'Elisa', 'Fábio']) await almoco.falar(n, '/presenca', n === 'Fábio' ? { ...vai, criancas: 1 } : vai);
  await api('POST', `/api/eventos/${almoco.id}/itens`, { itens: [{ nome: 'Lasanha', categoria: 'prato' }, { nome: 'Salada verde', categoria: 'acompanhamento' }, { nome: 'Pudim', categoria: 'sobremesa' }] });
  await almoco.falar('Ana', '/restricao', { restricao: 'Alergia a camarão', consentimento: true });
  await almoco.falar('Carla', '/despesas', { descricao: 'Ingredientes da lasanha', valor: 18000 });
  await almoco.falar('Elisa', '/despesas', { descricao: 'Bebidas', valor: 9000 });
  await almoco.falar('Carla', '/pix', { pixTipo: 'email', pixChave: 'carla@bora.local', pixTitular: 'Carla de Exemplo', pixCidade: 'Cambé' });
  e = await api('POST', `/api/eventos/${almoco.id}/contas`, { fechar: true });
  const doFabio = e.pagamentos.find((p: any) => p.de === 'Fábio Lins');
  await almoco.falar('Fábio', `/pagamentos/${doFabio.id}/comprovante`, IMAGEM, 'image/png');
  // Só agora o almoço vai para o passado: depois que o evento começa, o convidado não responde mais.
  await db.q('UPDATE eventos SET em = $2 WHERE id = $1', [almoco.id, emDias(-3, 13)]);

  const amigo = await marcar({ modulo: 'amigo', titulo: 'Amigo secreto de Reis', em: emDias(14, 19), local: 'Casa da Marina', precoMin: 5000, precoMax: 10000 });
  for (const n of ['Marina', 'Ana', 'Bruno', 'Carla', 'Diego', 'Gabi']) await amigo.falar(n, '/presenca', vai);
  await amigo.falar('Ana', '/desejos', { desejos: 'Livros de receita ou uma planta fácil de cuidar.' });
  await amigo.falar('Bruno', '/desejos', { desejos: 'Café em grãos.' });
  await api('POST', `/api/eventos/${amigo.id}/restricoes`, { deId: amigo.de('Ana').id, paraId: amigo.de('Bruno').id, ambos: true });
  await api('POST', `/api/eventos/${amigo.id}/sorteio`);

  for (const [nome, dias] of [['Elisa', 9], ['Marina', 21], ['Diego', 25]] as const) {
    const d = new Date(emDias(dias, 12));
    await api('PUT', `/api/pessoas/${id(nome)}/aniversario`, { dia: d.getUTCDate(), mes: d.getUTCMonth() + 1, ano: null });
  }
  const festa = await marcar({ modulo: 'festa', titulo: 'Aniversário da Elisa', em: emDias(9, 18), local: 'Salão do prédio', homenageadoId: id('Elisa') });
  e = await festa.falar('Elisa', '/presentes', { nome: 'Vaso de cerâmica' });
  await festa.falar('Elisa', '/presentes', { nome: 'Jogo de tabuleiro para quatro pessoas' });
  await festa.falar('Ana', `/presentes/${e.presentes[0].id}`, { reservar: true });
  await festa.falar('Ana', '/presenca', vai);
  await api('POST', `/api/eventos/${festa.id}/itens`, { itens: [{ nome: 'Bolo' }, { nome: 'Salgadinhos', quantidade: '100' }] });

  const vaquinha = await marcar({ modulo: 'vaquinha', titulo: 'Bicicleta para a Elisa', em: emDias(9, 12), homenageadoId: id('Elisa'), meta: 90000, sugerido: 10000, pixTipo: 'email', pixChave: 'marina@bora.local', pixTitular: 'Marina de Exemplo', pixCidade: 'Cambé' });
  for (const [nome, valor] of [['Ana', 10000], ['Bruno', 15000], ['Carla', 10000]] as const) {
    const { devo } = await vaquinha.falar(nome, '/contribuicao', { valor });
    await vaquinha.falar(nome, `/pagamentos/${devo[0].id}/comprovante`, IMAGEM, 'image/png');
    if (nome !== 'Carla') await api('POST', `/api/pagamentos/${devo[0].id}`, { acao: 'confirmar' });
  }

  const { id: campanha } = await api('POST', `/api/turmas/${turma}/campanhas`, {
    nome: 'A Mina Perdida', jogo: 'rpg', sistema: 'D&D', mestreId: id('Gabi'), local: 'Casa da Gabi', inicio: emDias(3, 19), frequencia: 'quinzenal', minimo: 3, jogadorIds: ['Marina', 'Bruno', 'Diego', 'Heitor'].map(id),
  });
  let k = await api('GET', `/api/campanhas/${campanha}`);
  const jogador = (nome: string) => k.jogadores.find((j: any) => j.nome.startsWith(nome));
  for (const [nome, personagem] of [['Bruno', 'Thorin, anão guerreiro'], ['Diego', 'Lyra, elfa maga'], ['Heitor', 'Pip, halfling ladino']] as const) await api('POST', `/api/publico/jogador/${jogador(nome).token}/personagem`, { personagem });
  for (const nome of ['Gabi', 'Bruno', 'Diego']) await api('POST', `/api/publico/jogador/${jogador(nome).token}/sessoes/${k.sessoes[0].id}/presenca`, vai);
  k = await api('POST', `/api/campanhas/${campanha}/sessoes`, { em: emDias(1, 20) });
  const passada = k.sessoes[0].id;
  await db.q(`UPDATE eventos SET em = now() - interval '11 days' WHERE id = $1`, [passada]);
  await api('POST', `/api/publico/jogador/${jogador('Gabi').token}/sessoes/${passada}/resumo`, { resumo: 'O grupo encontrou a entrada da mina e fez um acordo com os goblins da ponte.' });

  const marcarJogo = async (corpo: object, quem: string[], vao: string[]) => {
    const { id: grupo } = await api('POST', `/api/turmas/${turma}/campanhas`, { ...corpo, jogadorIds: quem.map(id) });
    const g = await api('GET', `/api/campanhas/${grupo}`);
    const de = (nome: string) => g.jogadores.find((j: any) => j.nome.startsWith(nome));
    for (const nome of vao) await api('POST', `/api/publico/jogador/${de(nome).token}/sessoes/${g.sessoes[0].id}/presenca`, vai);
    return de;
  };
  const futsal = await marcarJogo({ nome: 'Futsal do bairro', jogo: 'futsal', mestreId: id('Bruno'), local: 'Quadra da escola', inicio: emDias(2, 20), frequencia: 'semanal', minimo: 6 }, ['Marina', 'Ana', 'Diego', 'Fábio', 'Heitor', 'Gabi'], ['Bruno', 'Ana', 'Diego', 'Fábio']);
  for (const [nome, personagem] of [['Bruno', 'Goleiro'], ['Ana', 'Ala'], ['Diego', 'Fixo']] as const) await api('POST', `/api/publico/jogador/${futsal(nome).token}/personagem`, { personagem });
  await marcarJogo({ nome: 'Noite de Catan', jogo: 'tabuleiro', sistema: 'Catan', mestreId: id('Marina'), local: 'Casa da Marina', inicio: emDias(8, 19), frequencia: 'mensal', minimo: 3 }, ['Carla', 'Elisa', 'Heitor'], ['Marina', 'Carla']);

  // Um pedido de conta feito pela tela de entrada, para o dono responder em Conta.
  await api('POST', '/api/publico/conta', { nome: 'Igor Paiva', email: 'igor@bora.local', senha: 'demonstracao' }, undefined, '');

  // Gente de fora que entrou pelo link do bolão. Uma delas quer fazer parte da turma.
  await api('PUT', `/api/boloes/${virada.id}/entrada`, { aceita: true });
  await api('PUT', `/api/eventos/${churrasco.id}/entrada`, { aceita: true });
  b = await api('GET', `/api/boloes/${virada.id}`);
  const deFora = [];
  for (const [nome, telefone, cotas] of [['Joana Prado', '43 90000-0010', 2], ['Kaio Mendes', '43 90000-0011', 1]] as const) deFora.push((await api('POST', `/api/publico/entrar/bolao/${b.token}`, { nome, telefone, cotas }, undefined, '')).link as string);
  await api('POST', `/api/publico/pessoal/participacao/${deFora[1]!.slice(3)}/turma`, { nome: 'Kaio Mendes', email: 'kaio@bora.local', senha: 'demonstracao' }, undefined, '');

  b = await api('GET', `/api/boloes/${virada.id}`);
  return {
    app, db, cookie, conta, amiga,
    links: {
      convite: `/convite/${aberto.token}`, turma: `/b/${b.token}`, deFora: deFora[0]!, amigo: `/p/${b.participacoes.find((p: any) => p.nome === 'Fábio Lins').token}`,
      churrasco: `/v/${churrasco.de('Fábio').token}`, almoco: `/v/${almoco.de('Ana').token}`, amigoSecreto: `/v/${amigo.de('Ana').token}`,
      aniversariante: `/v/${festa.de('Elisa').token}`, vaquinha: `/v/${vaquinha.de('Diego').token}`,
      rpg: `/m/${jogador('Heitor').token}`, futsal: `/m/${futsal('Heitor').token}`,
    },
  };
}

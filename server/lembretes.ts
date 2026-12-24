import type { Banco } from './db.ts';

const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const TZ = 'America/Sao_Paulo';
const dia = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: TZ });
/** "hoje às 19:00", "amanhã às 11:00" ou "28/12 às 20:00". */
export function quando(d: Date | string, agora = new Date()): string {
  const x = new Date(d);
  const hora = x.toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  const nome = dia(x) === dia(agora) ? 'hoje' : dia(x) === dia(new Date(+agora + 86400_000)) ? 'amanhã' : x.toLocaleDateString('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit' });
  return `${nome} às ${hora}`;
}

/** Só para quem tem conta. O aviso tem uma chave, então passar de novo pela mesma situação não repete nada. */
export async function lembrar(db: Banco) {
  const novos: { u: string; t: string; bolao?: string; evento?: string; chave: string; titulo: string; texto: string }[] = [];
  const conta = 'JOIN pessoas p ON p.id = x.pessoa_id AND p.usuario_id IS NOT NULL';
  const logo = (coluna: string) => `${coluna} > now() AND ${coluna} < now() + interval '24 hours'`;

  for (const x of await db.q(`SELECT p.usuario_id AS u, b.turma_id AS t, b.id, x.id AS participacao, b.titulo, b.pagar_ate, x.cotas * b.valor_cota AS valor FROM participacoes x JOIN boloes b ON b.id = x.bolao_id ${conta}
    WHERE b.status = 'aberto' AND x.pagamento = 'pendente' AND ${logo('b.pagar_ate')}`)) {
    novos.push({ u: x.u, t: x.t, bolao: x.id, chave: `prazo:${x.participacao}:${+x.pagar_ate}`, titulo: x.titulo, texto: `O prazo para pagar ${reais(x.valor)} termina ${quando(x.pagar_ate)}.` });
  }
  for (const x of await db.q(`SELECT p.usuario_id AS u, e.turma_id AS t, e.id, e.titulo, e.em, e.local, x.resposta FROM convidados x JOIN eventos e ON e.id = x.evento_id ${conta}
    WHERE e.status = 'marcado' AND e.modulo <> 'vaquinha' AND x.resposta IN ('vou', 'talvez') AND ${logo('e.em')}`)) {
    novos.push({ u: x.u, t: x.t, evento: x.id, chave: `vespera:${x.id}:${+x.em}`, titulo: x.titulo, texto: `É ${quando(x.em)}${x.local ? `, em ${x.local}` : ''}.${x.resposta === 'talvez' ? ' Você respondeu talvez. Já dá para confirmar?' : ''}` });
  }
  // Sem prazo marcado, vale perguntar dois dias antes.
  const prazo = `coalesce(e.responder_ate, e.em - interval '1 day')`;
  for (const x of await db.q(`SELECT p.usuario_id AS u, e.turma_id AS t, e.id, e.titulo, e.em FROM convidados x JOIN eventos e ON e.id = x.evento_id ${conta}
    WHERE e.status = 'marcado' AND e.modulo <> 'vaquinha' AND x.resposta IS NULL AND ${logo(prazo)}`)) {
    novos.push({ u: x.u, t: x.t, evento: x.id, chave: `responder:${x.id}`, titulo: x.titulo, texto: `Falta a sua resposta: é ${quando(x.em)}. Você vai?` });
  }
  for (const x of await db.q(`SELECT p.usuario_id AS u, e.turma_id AS t, e.id, e.titulo, g.id AS pagamento, g.valor, r.nome AS para FROM pagamentos g JOIN convidados x ON x.id = g.de_id JOIN eventos e ON e.id = g.evento_id ${conta}
      JOIN convidados y ON y.id = g.para_id JOIN pessoas r ON r.id = y.pessoa_id
    WHERE g.situacao = 'pendente' AND e.status <> 'cancelado' AND e.contas_em < now() - interval '3 days' AND e.contas_em > now() - interval '30 days'`)) {
    novos.push({ u: x.u, t: x.t, evento: x.id, chave: `divida:${x.pagamento}`, titulo: x.titulo, texto: `Falta o seu acerto: ${reais(x.valor)} para ${String(x.para).split(' ')[0]}.` });
  }
  if (novos.length) {
    const c = <K extends keyof (typeof novos)[number]>(k: K) => novos.map((n) => n[k] ?? null);
    await db.q(`INSERT INTO avisos (usuario_id, turma_id, bolao_id, evento_id, chave, titulo, texto) SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::uuid[], $4::uuid[], $5::text[], $6::text[], $7::text[]) ON CONFLICT DO NOTHING`,
      [c('u'), c('t'), c('bolao'), c('evento'), c('chave'), c('titulo'), c('texto')]);
  }
  await db.q(`DELETE FROM avisos WHERE criado_em < now() - interval '90 days'`);
}

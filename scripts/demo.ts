import { lerGoogle } from '../server/google.ts';
import { semear } from './dados-demo.ts';

/** Demonstração com dados fictícios em memória. Tudo some ao encerrar. */
const { app, conta, amiga, links } = await semear({ google: lerGoogle(process.env) });
const porta = Number(process.env.PORT ?? 3000);
await app.listen({ host: '127.0.0.1', port: porta });
const base = `http://localhost:${porta}`;
console.log(`
Demonstração no ar, com dados fictícios que somem ao encerrar (Ctrl+C).

  Dono do servidor ${base}
                   ${conta.email} / ${conta.senha}
  Conta convidada  ${amiga.email} / ${amiga.senha}
  Convite aberto   ${base}${links.convite}
  Link da turma    ${base}${links.turma}
  Link de um amigo ${base}${links.amigo}

  Links pessoais, que abrem sem conta:
  Churrasco        ${base}${links.churrasco}
  Almoço, a pagar  ${base}${links.almoco}
  Amigo secreto    ${base}${links.amigoSecreto}
  Aniversariante   ${base}${links.aniversariante}
  Vaquinha         ${base}${links.vaquinha}
  Jogador de RPG   ${base}${links.rpg}
  Futsal           ${base}${links.futsal}
  Quadra a pagar   ${base}${links.partida}
  Enquete de data  ${base}${links.enquete}
  Cartão           ${base}${links.cartao}
`);

// Testes sintéticos de regressão: node cielo-dealer/test-integridade.js
const assert = require('node:assert/strict');
const CD = require('./core.js');
const H = ['Tipo de lançamento','Bandeira','Valor bruto','Valor líquido','Data de pagamento','Código da autorização','Número da parcela','Código da chave UR','Data da venda','Código da venda','NSU/DOC'];
const DH = ['TituloNumeroParcela','TituloDataEmissao','TituloDataVenc','TipoTituloDescr','TituloValor','TituloSaldo'];
const cielo = [H, ['Venda','Visa',100,97,'29/12/2026','123456',1,'UR1','28/12/2026','sale1','999'], ['Venda','Visa',80,78,'29/12/2026','555555',1,'UR2','28/12/2026','sale2','888']];
const dealer = [DH, ['123456/1','28/12/2026','29/12/2026','Visa',100,100], ['555555/1','28/12/2026','29/12/2026','Visa',150,150]];
const r = CD.run(cielo, dealer, { tolerance: 1 });
assert.equal(r.dealer.rows[0].status, CD.STATUS.OK);
assert.equal(r.dealer.rows[1].status, CD.STATUS.VALUE_DIFF);
assert.equal(r.summary.bridge.conc.count, 1);
assert.equal(r.summary.bridge.diff.valor, 15000);
assert.equal(r.summary.bridge.explain.find(x => x.id === 'valor').valor, 15000);
assert.equal(r.summary.bridge.residual.valor, 0);
assert.equal(r.summary.pending, 1);
const d2 = [DH, ['123456/1','28/12/2026','29/12/2026','Visa',100.5,100.5]];
assert.equal(CD.run(cielo, d2, { tolerance: 1 }).dealer.rows[0].status, CD.STATUS.OK_DIFF);
assert.equal(CD.run(cielo, d2, { tolerance: 0.1 }).dealer.rows[0].status, CD.STATUS.VALUE_DIFF);
// Mesmo código de autorização: selecionar a parcela de valor mais próximo, não a primeira.
const dup = [H, ['Venda','Visa',200,195,'29/12/2026','123456',1,'UR1','28/12/2026','sale0','111'], cielo[1]];
const p = CD.run(dup, [DH, dealer[1]], { tolerance: 1 });
assert.equal(p.dealer.rows[0].status, CD.STATUS.OK);
assert.equal(p.dealer.rows[0].match.gross, 10000);
assert.equal(p.sep.livre.filter(x => x.status === CD.STATUS.CIELO_ONLY).length, 1);
console.log('PASSOU: divergência acima da tolerância, valor dentro da tolerância, tolerância configurável, chave repetida e ponte de totais.');

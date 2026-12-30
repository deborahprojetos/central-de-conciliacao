/*
  Confronto Cielo × Dealer · núcleo de cálculo (v1.0)
  Etapas:
    1. Leitura dos dois arquivos (Cielo "Recebíveis Detalhado" e títulos em aberto do Dealer).
    2. Separação das cessões: dentro de cada Unidade de Recebível (UR) as vendas mais antigas
       (data e hora) são marcadas como cedidas até completar o valor cedido na UR.
    3. Confronto em camadas, cada parcela usada uma única vez:
       a. Autorização + parcela (TituloNumeroParcela) na base livre.
       b. Autorização + parcela na base cedida (cedido na Cielo, em aberto no Dealer).
       c. NSU + data da venda + bandeira + parcela + valor (± tolerância), por venda.
       d. Possível combinação: data da venda + bandeira + parcela + valor (± tolerância), base livre.
       e. Possível combinação na base cedida.
    4. Classificação do que sobrou e ponte entre os totais.
  Todos os valores são calculados em centavos (inteiros).
*/
(function (global) {
  'use strict';

  var STATUS = {
    OK: 'Conciliado',
    OK_DIFF: 'Conciliado com diferença dentro da tolerância',
    VALUE_DIFF: 'Divergência de valor – conferir',
    OK_NSU: 'Conciliado pelo NSU',
    POSSIBLE: 'Possível combinação',
    POSSIBLE_AMB: 'Possível combinação (ambígua)',
    PARCEL_DIFF: 'Possível combinação – parcelamento diferente',
    DATE_DIFF: 'Possível combinação – data da venda diferente',
    SPLIT: 'Possível combinação – valor lançado em partes',
    CEDED: 'Antecipado na Cielo – em aberto no Dealer',
    CEDED_POSSIBLE: 'Possível combinação – antecipado na Cielo, em aberto no Dealer',
    CEDED_SALE: 'Antecipado na Cielo – parcela anterior ao relatório, em aberto no Dealer',
    CEDED_NOTRACE: 'Antecipado – sem registro no relatório Cielo, em aberto no Dealer',
    AFTER: 'Só no Dealer – venda após o último dia do relatório Cielo',
    BEFORE: 'Só no Dealer – vencimento antes do início do relatório Cielo',
    NONE: 'Só no Dealer – sem correspondência',
    CIELO_ONLY: 'Só na Cielo'
  };
  var STATUS_ORDER = [STATUS.OK, STATUS.OK_DIFF, STATUS.OK_NSU, STATUS.VALUE_DIFF, STATUS.SPLIT, STATUS.DATE_DIFF, STATUS.PARCEL_DIFF, STATUS.POSSIBLE, STATUS.POSSIBLE_AMB,
    STATUS.CEDED, STATUS.CEDED_POSSIBLE, STATUS.CEDED_SALE, STATUS.CEDED_NOTRACE, STATUS.AFTER, STATUS.BEFORE, STATUS.NONE];

  /* ---------------- utilidades ---------------- */
  function norm(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  }
  function text(v) {
    if (v === null || v === undefined) return '';
    if (v instanceof Date) return v.toISOString();
    var s = String(v).trim();
    if (/^-?\d+\.0$/.test(s)) s = s.slice(0, -2);
    return s;
  }
  function toCents(value) {
    if (value === null || value === undefined || value === '') return 0;
    if (typeof value === 'number') return Math.round(value * 100);
    var s = String(value).trim().replace(/\s/g, '').replace(/R\$/i, '');
    var neg = /^-|-$/.test(s);
    s = s.replace(/-/g, '');
    if (!s) return 0;
    if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (s.indexOf(',') !== -1) s = s.replace(',', '.');
    var n = Number(s);
    if (!isFinite(n)) throw new Error('Valor inválido: ' + value);
    return Math.round(n * 100) * (neg ? -1 : 1);
  }
  // Data sem horário, em UTC (dd/mm/aaaa, aaaa-mm-dd, Date ou número serial do Excel).
  function toDate(value) {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date && !isNaN(value.getTime())) {
      // Data criada no fuso local: soma 12 h para não cair no dia anterior por segundos de diferença.
      var t = new Date(value.getTime() + 12 * 3600 * 1000);
      return Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
    }
    if (typeof value === 'number' && value > 20000 && value < 80000) {
      return Math.floor(value + 1e-6 - 25569) * 86400000; // número serial do Excel
    }
    var s = text(value), m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return null;
  }
  function toMinutes(value) {
    if (value === null || value === undefined || value === '') return 0;
    if (value instanceof Date) return value.getHours() * 60 + value.getMinutes();
    if (typeof value === 'number') return Math.round((value % 1) * 1440);
    var m = String(value).match(/(\d{1,2}):(\d{2})/);
    return m ? (+m[1]) * 60 + (+m[2]) : 0;
  }
  function dateBR(t) {
    if (t === null || t === undefined) return '';
    var d = new Date(t);
    return String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + d.getUTCFullYear();
  }
  function moneyBR(c) {
    return (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }
  function stripZeros(s) { var x = String(s || '').replace(/^0+(?=.)/, ''); return x; }
  // Autorização: retira só o "R" inicial de códigos "R + números" e os zeros à esquerda.
  function normAuth(s) {
    var x = text(s).toUpperCase();
    if (/^R\d+$/.test(x)) x = x.slice(1);
    return stripZeros(x);
  }
  // Bandeiras: o Dealer e a Cielo nem sempre usam o mesmo nome. O confronto compara pela
  // bandeira "mãe" (crédito e débito da mesma rede são a mesma bandeira na Cielo):
  //   Maestro / Mastercard débito → Mastercard · Visa Electron / Visa débito → Visa
  //   Elo crédito / Elo débito → Elo · American Express → Amex · Hiper / Hipercard → Hipercard
  // Variações como "MASTER (CIELO) 21X", "VISA - LINK" ou "ELO CREDITO - LINK" também caem na bandeira mãe.
  var BRANDS = [
    [/MAESTRO|MASTER/, 'Mastercard'],
    [/VISA|ELECTRON/, 'Visa'],
    [/\bELO\b/, 'Elo'],
    [/AMEX|AMERICAN/, 'Amex'],
    [/HIPER/, 'Hipercard'],
    [/DINERS/, 'Diners'],
    [/CABAL/, 'Cabal'],
    [/SOROCRED/, 'Sorocred'],
    [/\bJCB\b/, 'JCB'],
    [/DISCOVER/, 'Discover'],
    [/BANESCARD/, 'Banescard'],
    [/GOOD ?CARD/, 'Goodcard']
  ];
  function brand(s) {
    var n = norm(s);
    if (!n) return '';
    for (var i = 0; i < BRANDS.length; i++) if (BRANDS[i][0].test(n)) return BRANDS[i][1];
    return String(s).trim();
  }
  function isDebit(s) { return /MAESTRO|ELECTRON|DEBITO/.test(norm(s)); }
  function parcelOf(v) { var n = parseInt(text(v), 10); return isFinite(n) && n > 0 ? n : 1; }

  /* ---------------- leitura da planilha ---------------- */
  // Recalcula o tamanho real da aba (alguns Excel declaram um tamanho menor que o conteúdo).
  function sheetMatrix(XLSX, ws) {
    var maxR = 0, maxC = 0;
    Object.keys(ws).forEach(function (k) {
      if (k.charAt(0) === '!') return;
      var a = XLSX.utils.decode_cell(k);
      if (a.r > maxR) maxR = a.r;
      if (a.c > maxC) maxC = a.c;
    });
    var out = [];
    for (var r = 0; r <= maxR; r++) {
      var row = [];
      for (var c = 0; c <= maxC; c++) {
        var cell = ws[XLSX.utils.encode_cell({ r: r, c: c })];
        row.push(cell ? (cell.t === 'd' ? cell.v : cell.v) : null);
      }
      out.push(row);
    }
    return out;
  }
  function findHeader(matrix, markers) {
    for (var r = 0; r < Math.min(matrix.length, 60); r++) {
      var vals = matrix[r].map(function (v) { return norm(v); });
      if (markers.every(function (m) { return vals.indexOf(norm(m)) !== -1; })) return r;
    }
    return -1;
  }
  function columnMap(headerRow) {
    var map = {};
    headerRow.forEach(function (h, i) { var k = norm(h); if (k && !(k in map)) map[k] = i; });
    return function (name) { var i = map[norm(name)]; return i === undefined ? -1 : i; };
  }

  /* ---------------- Etapa 1a · Cielo ---------------- */
  function parseCielo(matrix) {
    var h = findHeader(matrix, ['Tipo de lançamento', 'Valor bruto', 'Valor líquido', 'Código da autorização']);
    if (h < 0) throw new Error('Arquivo Cielo: cabeçalho não encontrado. Use o relatório "Recebíveis Detalhado – Lançamentos" exportado em Excel.');
    var col = columnMap(matrix[h]);
    var required = ['Tipo de lançamento', 'Bandeira', 'Valor bruto', 'Valor líquido', 'Data de pagamento', 'Código da autorização',
      'Número da parcela', 'Código da chave UR'];
    var missing = required.filter(function (n) { return col(n) < 0; });
    if (col('Data da venda') < 0 && col('Data do lançamento') < 0) missing.push('Data da venda');
    if (missing.length) throw new Error('Arquivo Cielo: colunas não encontradas:\n- ' + missing.join('\n- '));

    // Totalizador e filtro do relatório (acima do cabeçalho).
    var total = null, filterStart = null, filterEnd = null;
    for (var r = 0; r < h; r++) {
      var row = matrix[r];
      for (var c = 0; c < row.length; c++) {
        var t = norm(row[c]);
        if (t === 'VALOR BRUTO' && matrix[r + 1]) {
          var gross = matrix[r + 1][c], net = null;
          for (var c2 = 0; c2 < row.length; c2++) if (norm(row[c2]) === 'VALOR LIQUIDO') net = matrix[r + 1][c2];
          try { total = { gross: toCents(gross), net: net === null ? null : toCents(net) }; } catch (e) { total = null; }
        }
        var f = String(row[c] || '').match(/Data de pagamento:\s*(\d{2}\/\d{2}\/\d{4})\s*(?:à|a|até)\s*(\d{2}\/\d{2}\/\d{4})/i);
        if (f) { filterStart = toDate(f[1]); filterEnd = toDate(f[2]); }
      }
    }

    var get = function (row, name) { var i = col(name); return i < 0 ? null : row[i]; };
    var rows = [], warnings = [];
    for (var i = h + 1; i < matrix.length; i++) {
      var raw = matrix[i];
      if (!raw || raw.every(function (v) { return v === null || v === ''; })) continue;
      var tipo = text(get(raw, 'Tipo de lançamento'));
      var grossV = get(raw, 'Valor bruto');
      if (!tipo && (grossV === null || grossV === '')) continue;
      var aut = get(raw, 'Código da autorização');
      aut = typeof aut === 'number' ? String(aut).padStart(6, '0') : text(aut);
      var saleDate = toDate(get(raw, 'Data da venda')) || toDate(get(raw, 'Data do lançamento'));
      var r0 = {
        row: i + 1,
        tipo: tipo,
        bandeira: brand(get(raw, 'Bandeira')),
        bandeiraRaw: text(get(raw, 'Bandeira')),
        gross: toCents(grossV),
        fee: toCents(get(raw, 'Taxa/tarifa')),
        net: toCents(get(raw, 'Valor líquido')),
        payDate: toDate(get(raw, 'Data de pagamento')),
        launchDate: toDate(get(raw, 'Data do lançamento')),
        saleDate: saleDate,
        minutes: toMinutes(get(raw, 'Hora da venda')),
        hora: text(get(raw, 'Hora da venda')),
        aut: aut,
        autNorm: normAuth(aut),
        nsu: text(get(raw, 'NSU/DOC')),
        nsuNorm: stripZeros(text(get(raw, 'NSU/DOC'))),
        parcRaw: text(get(raw, 'Número da parcela')),
        parc: parcelOf(get(raw, 'Número da parcela')),
        totalParc: text(get(raw, 'Quantidade total de parcelas')),
        saleTotal: (function (v) { try { return v === null || v === '' ? null : toCents(v); } catch (e) { return null; } })(get(raw, 'Valor total da transação')),
        saleId: text(get(raw, 'Código da venda')),
        estab: text(get(raw, 'Estabelecimento')),
        statusPag: text(get(raw, 'Status de pagamento')),
        ur: text(get(raw, 'Código da chave UR')),
        negDate: text(get(raw, 'Data da negociação')),
        negId: text(get(raw, 'Identificação da negociação na Cielo')),
        negCnpj: text(get(raw, 'Instituição responsável pela negociação (CNPJ)')),
        descricao: text(get(raw, 'Descrição'))
      };
      var tn = norm(tipo);
      if (/CEDID/.test(tn)) r0.kind = 'cessao';
      else if (/^VENDA/.test(tn) || (r0.aut && !/CANCEL|COMPENSA/.test(tn))) r0.kind = 'venda';
      else r0.kind = 'outro';
      if (r0.kind === 'venda') {
        if (!r0.saleId) r0.saleId = r0.autNorm + '|' + r0.saleDate;
        r0.key = r0.autNorm + '/' + r0.parc;
      }
      rows.push(r0);
    }
    if (!rows.length) throw new Error('Arquivo Cielo: nenhum lançamento encontrado.');
    var sales = rows.filter(function (x) { return x.kind === 'venda'; });
    var lastSale = sales.reduce(function (a, x) { return x.saleDate !== null && (a === null || x.saleDate > a) ? x.saleDate : a; }, null);
    var firstPay = rows.reduce(function (a, x) { return x.payDate !== null && (a === null || x.payDate < a) ? x.payDate : a; }, null);
    return {
      rows: rows, warnings: warnings, total: total,
      filterStart: filterStart, filterEnd: filterEnd,
      paymentStart: filterStart !== null ? filterStart : firstPay,
      lastSaleDate: lastSale
    };
  }

  /* ---------------- Etapa 1b · Dealer ---------------- */
  function parseDealer(matrix) {
    var h = findHeader(matrix, ['TituloNumeroParcela', 'TituloValor']);
    if (h < 0) throw new Error('Arquivo Dealer: cabeçalho não encontrado (colunas TituloNumeroParcela e TituloValor).');
    var col = columnMap(matrix[h]);
    var required = ['TituloNumeroParcela', 'TituloDataEmissao', 'TituloDataVenc', 'TipoTituloDescr', 'TituloValor'];
    var missing = required.filter(function (n) { return col(n) < 0; });
    if (missing.length) throw new Error('Arquivo Dealer: colunas não encontradas:\n- ' + missing.join('\n- '));
    var get = function (row, name) { var i = col(name); return i < 0 ? null : row[i]; };
    var rows = [];
    for (var i = h + 1; i < matrix.length; i++) {
      var raw = matrix[i];
      if (!raw || raw.every(function (v) { return v === null || v === ''; })) continue;
      var np = text(get(raw, 'TituloNumeroParcela'));
      if (!np) continue;
      var parts = np.split('/');
      var numero = normAuth(parts[0]);
      var valor = toCents(get(raw, 'TituloValor'));
      var saldoRaw = get(raw, 'TituloSaldo');
      var d = {
        row: i + 1,
        codigo: text(get(raw, 'TituloCodigo')),
        empresa: text(get(raw, 'TituloEmpresaNome')),
        numeroParcela: np,
        numero: numero,
        parc: parcelOf(parts[1]),
        emissao: toDate(get(raw, 'TituloDataEmissao')),
        venc: toDate(get(raw, 'TituloDataVenc')),
        tipo: text(get(raw, 'TipoTituloDescr')),
        bandeira: brand(get(raw, 'TipoTituloDescr')),
        debito: isDebit(get(raw, 'TipoTituloDescr')),
        depto: text(get(raw, 'TituloDeptoDescr')),
        vendedor: text(get(raw, 'TitNomeVendedor')),
        valor: valor,
        pago: toCents(get(raw, 'TitPago')),
        saldo: saldoRaw === null || saldoRaw === '' ? valor : toCents(saldoRaw),
        atraso: text(get(raw, 'TitDiasAtraso'))
      };
      d.key = numero + '/' + d.parc;
      d.vendaId = numero + '|' + d.emissao + '|' + d.bandeira;
      rows.push(d);
    }
    if (!rows.length) throw new Error('Arquivo Dealer: nenhum título encontrado.');
    return { rows: rows };
  }

  /* ---------------- Etapa 2 · cessões ---------------- */
  function separateCessions(cielo) {
    var byUr = {};
    cielo.rows.forEach(function (r, idx) {
      r.idx = idx;
      if (r.kind === 'outro') return;
      var g = byUr[r.ur] || (byUr[r.ur] = { sales: [], ceded: 0, cessions: [] });
      if (r.kind === 'venda') g.sales.push(r);
      else { g.ceded += -r.net; g.cessions.push(r); }
    });
    var urWithCession = 0, urClosed = 0, openUr = [];
    Object.keys(byUr).forEach(function (ur) {
      var g = byUr[ur];
      g.sales.sort(function (a, b) {
        return (a.saleDate - b.saleDate) || (a.minutes - b.minutes) || (a.idx - b.idx);
      });
      var acc = 0, cededSum = 0;
      g.sales.forEach(function (s) {
        acc += s.net;
        s.ceded = g.ceded > 0 && acc <= g.ceded + 1;
        if (s.ceded) cededSum += s.net;
      });
      if (g.ceded !== 0) {
        urWithCession++;
        if (Math.abs(cededSum - g.ceded) <= 1) urClosed++;
        else openUr.push({ ur: ur, ceded: g.ceded, found: cededSum });
      }
      var negDates = g.cessions.map(function (c) { return c.launchDate; }).filter(function (x) { return x !== null; });
      g.sales.forEach(function (s) { s.negDates = negDates; });
    });
    var sales = cielo.rows.filter(function (r) { return r.kind === 'venda'; });
    var livre = sales.filter(function (r) { return !r.ceded; });
    var cedidas = sales.filter(function (r) { return r.ceded; });
    var excluidos = cielo.rows.filter(function (r) { return r.kind !== 'venda'; });
    return { livre: livre, cedidas: cedidas, excluidos: excluidos, urWithCession: urWithCession, urClosed: urClosed, openUr: openUr };
  }

  /* ---------------- Etapa 3 · confronto ---------------- */
  function indexBy(list, keyFn) {
    var m = {};
    list.forEach(function (x) { var k = keyFn(x); (m[k] || (m[k] = [])).push(x); });
    return m;
  }
  function groupSales(list) {
    var m = {}, order = [];
    list.forEach(function (x) { if (!m[x.saleId]) { m[x.saleId] = []; order.push(x.saleId); } m[x.saleId].push(x); });
    return order.map(function (k) { return { id: k, rows: m[k] }; });
  }

  function reconcile(cielo, dealer, sep, opts) {
    var tol = Math.round((opts && opts.tolerance != null ? opts.tolerance : 1) * 100);
    var used = new Set();
    var D = dealer.rows;
    D.forEach(function (d) { d.status = null; d.match = null; d.criterio = ''; d.layer = 0; });
    function link(d, c, status, criterio, layer) {
      d.status = status; d.match = c; d.criterio = criterio; d.layer = layer; used.add(c.idx); c.matchedBy = d;
    }
    var layers = [];
    function layerStats(n, name) {
      var rows = D.filter(function (d) { return d.layer === n; });
      layers.push({ n: n, name: name, count: rows.length, valor: rows.reduce(function (a, d) { return a + d.valor; }, 0) });
    }

    // a. autorização + parcela, base livre.
    //    Pares candidatos ordenados pela menor diferença de valor, para que, com chaves repetidas,
    //    cada parcela da Cielo fique com o título de valor mais próximo.
    var kl = indexBy(sep.livre, function (c) { return c.key; });
    var pairs1 = [];
    D.forEach(function (d) {
      (kl[d.key] || []).forEach(function (c) {
        if (c.saleDate === d.emissao && c.bandeira === d.bandeira) pairs1.push({ d: d, c: c, delta: Math.abs(d.valor - c.gross) });
      });
    });
    pairs1.sort(function (a, b) { return a.delta - b.delta || a.c.idx - b.c.idx || a.d.row - b.d.row; });
    pairs1.forEach(function (p) {
      if (p.d.status || used.has(p.c.idx)) return;
      link(p.d, p.c, p.delta > tol ? STATUS.VALUE_DIFF : (p.delta <= 1 ? STATUS.OK : STATUS.OK_DIFF), 'Autorização + parcela', 1);
    });
    // 1b. Valor lançado em partes: a parcela da Cielo já ficou com um título (com diferença) e
    //     sobram títulos com a mesma autorização, parcela, data e bandeira cuja soma fecha o valor.
    (function () {
      var rest = indexBy(D.filter(function (d) { return !d.status; }), function (d) { return d.key + '|' + d.emissao + '|' + d.bandeira; });
      D.forEach(function (main) {
        if (main.layer !== 1 || !main.match || Math.abs(main.valor - main.match.gross) <= 1) return;
        var extra = (rest[main.key + '|' + main.emissao + '|' + main.bandeira] || []).filter(function (d) { return !d.status; });
        if (!extra.length) return;
        var c = main.match, total = main.valor + extra.reduce(function (a, d) { return a + d.valor; }, 0);
        if (Math.abs(total - c.gross) > 1) return;
        var crit = 'Autorização + parcela + data + bandeira · ' + [main].concat(extra).map(function (d) { return moneyBR(d.valor); }).join(' + ') + ' = ' + moneyBR(total) + ' (Cielo ' + moneyBR(c.gross) + ')';
        var info = { parts: [main].concat(extra), total: total, cielo: c };
        main.status = STATUS.SPLIT; main.criterio = crit; main.layer = 1.5; main.split = info;
        extra.forEach(function (d) { d.status = STATUS.SPLIT; d.criterio = crit; d.layer = 1.5; d.split = info; d.match = null; d.splitOf = c; });
      });
    })();
    layerStats(1, 'Autorização + parcela (base livre)');
    layerStats(1.5, 'Valor lançado em partes');

    // b. autorização + parcela, base cedida
    var kc = indexBy(sep.cedidas, function (c) { return c.key; });
    D.forEach(function (d) {
      if (d.status) return;
      var c = (kc[d.key] || []).filter(function (x) { return !used.has(x.idx) && x.saleDate === d.emissao; })[0];
      if (c) link(d, c, STATUS.CEDED, 'Autorização + parcela (base cedida)', 2);
    });
    layerStats(2, 'Autorização + parcela (base cedida)');

    // c, d, e: por venda (todas as parcelas do título juntas)
    function bySale(base, filterFn, status, criterio, layer, flagAmbiguous) {
      var groups = {}, order = [];
      D.forEach(function (d) { if (d.status) return; if (!groups[d.vendaId]) { groups[d.vendaId] = []; order.push(d.vendaId); } groups[d.vendaId].push(d); });
      order.sort();
      order.forEach(function (vid) {
        var g = groups[vid], d0 = g[0];
        var cand = base.filter(function (c) { return !used.has(c.idx) && c.saleDate === d0.emissao && c.bandeira === d0.bandeira && filterFn(c, d0); });
        if (!cand.length) return;
        var scored = groupSales(cand).map(function (s) {
          var taken = new Set(), pairs = [], diff = 0;
          g.forEach(function (d) {
            var best = null;
            s.rows.forEach(function (c) {
              if (taken.has(c.idx) || c.parc !== d.parc) return;
              var df = Math.abs(c.gross - d.valor);
              if (df <= tol && (!best || df < best.df)) best = { c: c, df: df };
            });
            if (best) { taken.add(best.c.idx); pairs.push({ d: d, c: best.c }); diff += best.df; }
          });
          return { pairs: pairs, diff: diff };
        }).filter(function (s) { return s.pairs.length; });
        if (!scored.length) return;
        scored.sort(function (a, b) { return (b.pairs.length - a.pairs.length) || (a.diff - b.diff); });
        var win = scored[0];
        var amb = flagAmbiguous && scored.length > 1 && scored[1].pairs.length === win.pairs.length;
        win.pairs.forEach(function (p) { link(p.d, p.c, amb ? STATUS.POSSIBLE_AMB : status, criterio, layer); });
      });
    }
    var tolTxt = '± ' + moneyBR(tol);
    bySale(sep.livre, function (c, d) { return c.nsuNorm && c.nsuNorm === d.numero; }, STATUS.OK_NSU, 'NSU + data + bandeira + parcela + valor (' + tolTxt + ')', 3, false);
    layerStats(3, 'NSU + data da venda + bandeira + parcela + valor');
    // 4. Data da venda lançada errada: mesma autorização (ou NSU), parcela, bandeira e valor;
    //    só a data da venda difere (até DATE_WINDOW dias).
    var DATE_WINDOW = (opts && opts.dateWindow != null ? opts.dateWindow : 5) * 86400000;
    (function () {
      var groups = {}, order = [];
      D.forEach(function (d) { if (d.status || !d.numero || d.emissao === null) return; if (!groups[d.vendaId]) { groups[d.vendaId] = []; order.push(d.vendaId); } groups[d.vendaId].push(d); });
      order.forEach(function (vid) {
        var g = groups[vid], d0 = g[0];
        var cand = sep.livre.filter(function (c) {
          return !used.has(c.idx) && c.bandeira === d0.bandeira && c.saleDate !== null && c.saleDate !== d0.emissao &&
            Math.abs(c.saleDate - d0.emissao) <= DATE_WINDOW && (c.autNorm === d0.numero || c.nsuNorm === d0.numero);
        });
        if (!cand.length) return;
        var best = null;
        groupSales(cand).forEach(function (sl) {
          var taken = new Set(), pairs = [];
          g.forEach(function (d) {
            var c = sl.rows.filter(function (x) { return !taken.has(x.idx) && x.parc === d.parc && Math.abs(x.gross - d.valor) <= tol; })
              .sort(function (a, b) { return Math.abs(a.gross - d.valor) - Math.abs(b.gross - d.valor); })[0];
            if (c) { taken.add(c.idx); pairs.push({ d: d, c: c }); }
          });
          if (pairs.length && (!best || pairs.length > best.pairs.length || (pairs.length === best.pairs.length && Math.abs(sl.rows[0].saleDate - d0.emissao) < Math.abs(best.rows[0].saleDate - d0.emissao)))) best = { pairs: pairs, rows: sl.rows };
        });
        if (!best) return;
        var days = Math.round((best.rows[0].saleDate - d0.emissao) / 86400000);
        var crit = 'Autorização/NSU + parcela + bandeira + valor (± ' + moneyBR(tol) + ') · venda na Cielo em ' + dateBR(best.rows[0].saleDate) +
          ' (' + (days > 0 ? '+' : '') + days + ' dia' + (Math.abs(days) === 1 ? '' : 's') + ')';
        best.pairs.forEach(function (p) { link(p.d, p.c, STATUS.DATE_DIFF, crit, 4); });
      });
    })();
    layerStats(4, 'Data da venda diferente');
    // 4. Parcelamento lançado diferente: mesma venda (autorização ou NSU + data + bandeira),
    //    quantidade/valor de parcelas diferente, mas o total da venda bate.
    (function () {
      var mode = function (vals) { var c = {}, best = null; vals.forEach(function (v) { c[v] = (c[v] || 0) + 1; if (best === null || c[v] > c[best]) best = v; }); return Number(best); };
      function pending() {
        var groups = {}, order = [];
        D.forEach(function (d) { if (d.status) return; if (!groups[d.vendaId]) { groups[d.vendaId] = []; order.push(d.vendaId); } groups[d.vendaId].push(d); });
        return order.map(function (k) { return groups[k]; });
      }
      function dealerSide(g) {
        var dN = g.reduce(function (a, d) { return Math.max(a, d.parc); }, 0), dVal = mode(g.map(function (d) { return d.valor; }));
        return { n: dN, val: dVal, total: g.reduce(function (a, d) { return a + d.valor; }, 0) + Math.max(0, dN - g.length) * dVal };
      }
      function fits(g, ds, keyFn) {
        var d0 = g[0];
        var cand = sep.livre.filter(function (c) { return !used.has(c.idx) && c.saleDate === d0.emissao && c.bandeira === d0.bandeira && keyFn(c, d0); });
        return groupSales(cand).map(function (s) {
          var rows = s.rows, r0 = rows[0];
          var cN = parseInt(r0.totalParc, 10) || rows.reduce(function (a, c) { return Math.max(a, c.parc); }, 0);
          var cVal = mode(rows.map(function (c) { return c.gross; }));
          var cTotal = r0.saleTotal != null ? r0.saleTotal : rows.reduce(function (a, c) { return a + c.gross; }, 0) + Math.max(0, cN - rows.length) * cVal;
          return { id: s.id, rows: rows, cN: cN, cVal: cVal, cTotal: cTotal, delta: Math.abs(ds.total - cTotal), differs: cN !== ds.n || Math.abs(cVal - ds.val) > tol };
        }).filter(function (f) { return f.differs && f.delta <= tol; }).sort(function (a, b) { return a.delta - b.delta; });
      }
      function apply(g, ds, f, prefix) {
        var crit = prefix + ' · Dealer ' + ds.n + '× ' + moneyBR(ds.val) + ' = ' + moneyBR(ds.total) + ' · Cielo ' + f.cN + '× ' + moneyBR(f.cVal) + ' = ' + moneyBR(f.cTotal);
        var info = { rows: f.rows, dealerParcels: ds.n, dealerValue: ds.val, dealerTotal: ds.total, cieloParcels: f.cN, cieloValue: f.cVal, cieloTotal: f.cTotal,
          cieloOpen: f.rows.reduce(function (a, c) { return a + c.gross; }, 0), withKey: prefix.indexOf('Sem') !== 0 };
        g.forEach(function (d) { d.status = STATUS.PARCEL_DIFF; d.match = null; d.group = info; d.criterio = crit; d.layer = 5; });
        f.rows.forEach(function (c) { used.add(c.idx); c.matchedBy = g[0]; c.group = info; });
      }
      // 4a. com chave: TituloNumero = autorização ou NSU
      pending().forEach(function (g) {
        if (!g[0].numero) return;
        var ds = dealerSide(g);
        var f = fits(g, ds, function (c, d0) { return c.autNorm === d0.numero || c.nsuNorm === d0.numero; })[0];
        if (f) apply(g, ds, f, 'Autorização/NSU + data + bandeira');
      });
      // 4b. sem chave (número digitado errado): só quando a venda da Cielo é a única que fecha
      //     e nenhum outro título pendente do mesmo dia/bandeira fecha com ela.
      var proposals = [], bySaleId = {};
      pending().forEach(function (g) {
        var ds = dealerSide(g);
        var list = fits(g, ds, function () { return true; });
        if (list.length !== 1) return;
        proposals.push({ g: g, ds: ds, f: list[0] });
        bySaleId[list[0].id] = (bySaleId[list[0].id] || 0) + 1;
      });
      proposals.forEach(function (p) {
        if (bySaleId[p.f.id] !== 1 || p.g[0].status) return;
        apply(p.g, p.ds, p.f, 'Sem autorização/NSU · data + bandeira + total único');
      });
    })();
    layerStats(5, 'Parcelamento diferente · total da venda');
    bySale(sep.livre, function () { return true; }, STATUS.POSSIBLE, 'Data + bandeira + parcela + valor (' + tolTxt + ')', 6, true);
    layerStats(6, 'Possível combinação · base livre');
    bySale(sep.cedidas, function () { return true; }, STATUS.CEDED_POSSIBLE, 'Data + bandeira + parcela + valor (' + tolTxt + ') na base cedida', 7, false);
    layerStats(7, 'Possível combinação · base cedida');

    // Camada 8 · parcela anterior ao relatório de uma venda antecipada.
    // Se outra parcela do mesmo título (mesmo número, emissão, bandeira e valor) foi
    // localizada como antecipada na Cielo, esta parcela pertence à mesma venda: foi paga
    // ou antecipada antes do início do relatório e por isso não aparece no arquivo.
    (function () {
      var ceded = {};
      D.forEach(function (d) {
        if (d.status !== STATUS.CEDED && d.status !== STATUS.CEDED_POSSIBLE) return;
        var k = String(d.numeroParcela).split('/')[0] + '|' + d.emissao + '|' + d.bandeira;
        (ceded[k] = ceded[k] || []).push(d);
      });
      D.forEach(function (d) {
        if (d.status) return;
        var sib = ceded[String(d.numeroParcela).split('/')[0] + '|' + d.emissao + '|' + d.bandeira];
        if (!sib) return;
        var ref = sib.filter(function (x) { return Math.abs(x.valor - d.valor) <= tol; })[0];
        if (!ref) return;
        d.status = STATUS.CEDED_SALE;
        d.layer = 8;
        d.saleRef = ref.match;
        d.criterio = 'Mesma venda das parcelas antecipadas (' + ref.match.aut + '); parcela paga antes de ' + (cielo.paymentStart !== null ? dateBR(cielo.paymentStart) : 'início do relatório');
      });
      // b. A venda está na base antecipada da Cielo pela autorização/NSU (mesma data, bandeira e
      //    valor da parcela), mesmo que as outras parcelas já tenham sido baixadas no Dealer.
      var cIdx = {};
      sep.cedidas.forEach(function (c) {
        [c.autNorm, c.nsuNorm].forEach(function (k) { if (!k) return; var key = k + '|' + c.saleDate + '|' + c.bandeira; (cIdx[key] = cIdx[key] || []).push(c); });
      });
      D.forEach(function (d) {
        if (d.status) return;
        var n = normAuth(String(d.numeroParcela).split('/')[0]);
        var hit = (cIdx[n + '|' + d.emissao + '|' + d.bandeira] || []).filter(function (c) { return Math.abs(c.gross - d.valor) <= tol; })[0];
        if (!hit) return;
        d.status = STATUS.CEDED_SALE;
        d.layer = 8;
        d.saleRef = hit;
        d.criterio = 'Venda antecipada na Cielo (' + hit.aut + '); parcela paga antes de ' + (cielo.paymentStart !== null ? dateBR(cielo.paymentStart) : 'início do relatório');
      });
    })();
    layerStats(8, 'Parcela anterior ao relatório · venda antecipada');

    // Sobras
    D.forEach(function (d) {
      if (d.status) return;
      if (cielo.lastSaleDate !== null && d.emissao !== null && d.emissao > cielo.lastSaleDate) d.status = STATUS.AFTER;
      else if (cielo.paymentStart !== null && d.venc !== null && d.venc < cielo.paymentStart) d.status = STATUS.BEFORE;
      else d.status = STATUS.NONE;
    });
    // Camada 9 · sem nenhum registro da venda no relatório Cielo (cartão de crédito).
    // Sem autorização/NSU com a mesma data da venda em nenhuma linha do relatório (qualquer bandeira):
    // a parcela foi antecipada/paga antes do período e não teve baixa no Dealer.
    (function () {
      var trace = {};
      cielo.rows.forEach(function (c) {
        [c.autNorm, c.nsuNorm].forEach(function (k) { if (k) trace[k + '|' + c.saleDate] = true; });
      });
      D.forEach(function (d) {
        if (d.status !== STATUS.NONE) return;
        if (d.debito) return;
        var n = normAuth(String(d.numeroParcela).split('/')[0]);
        if (trace[n + '|' + d.emissao]) return;
        d.status = STATUS.CEDED_NOTRACE;
        d.layer = 9;
        d.criterio = 'Venda sem registro no relatório Cielo (pagamentos a partir de ' + (cielo.paymentStart !== null ? dateBR(cielo.paymentStart) : '—') + '); tratada como antecipada sem baixa';
      });
    })();
    layerStats(9, 'Sem registro na Cielo · tratado como antecipado');
    sep.livre.forEach(function (c) { c.status = used.has(c.idx) ? c.matchedBy.status : STATUS.CIELO_ONLY; });
    sep.cedidas.forEach(function (c) { c.status = used.has(c.idx) ? c.matchedBy.status : 'Antecipada (removida do confronto)'; });
    return { layers: layers, tolerance: tol };
  }

  /* ---------------- Etapa 4 · resumo e ponte ---------------- */
  function sum(list, f) { return list.reduce(function (a, x) { return a + (f(x) || 0); }, 0); }
  function summarize(cielo, dealer, sep, rec) {
    var D = dealer.rows;
    var byStatus = STATUS_ORDER.map(function (s) {
      var rows = D.filter(function (d) { return d.status === s; });
      return { status: s, count: rows.length, valor: sum(rows, function (d) { return d.valor; }), saldo: sum(rows, function (d) { return d.saldo; }),
        cielo: s === STATUS.PARCEL_DIFF ? sum(sep.livre.filter(function (c) { return c.status === s; }), function (c) { return c.gross; }) : sum(rows, function (d) { return d.match ? d.match.gross : 0; }) };
    }).filter(function (x) { return x.count; });
    var sel = function (arr) { return D.filter(function (d) { return arr.indexOf(d.status) !== -1; }); };
    var line = function (label, rows, note) { return { label: label, count: rows.length, valor: sum(rows, function (d) { return d.valor; }), saldo: sum(rows, function (d) { return d.saldo; }), note: note || '' }; };

    var conc = sel([STATUS.OK, STATUS.OK_DIFF, STATUS.OK_NSU]);
    var total = line('Total Dealer', D);
    var concL = line('(−) Conciliados com a Cielo livre', conc);
    var diffL = { label: 'Diferença a explicar', valor: total.valor - concL.valor, saldo: total.saldo - concL.saldo };
    var after = cielo.lastSaleDate !== null ? dateBR(cielo.lastSaleDate) : '—';
    var before = cielo.paymentStart !== null ? dateBR(cielo.paymentStart) : '—';
    var grp = function (id, label, sts, note, tone) { var l = line(label, sel(sts), note); l.id = id; l.statuses = sts; l.tone = tone; return l; };
    var explain = [
      grp('valor', 'Divergência de valor', [STATUS.VALUE_DIFF], 'Conferir valor do título e valor bruto da Cielo', 'red'),
      grp('cedidos', 'Antecipados', [STATUS.CEDED, STATUS.CEDED_POSSIBLE, STATUS.CEDED_SALE, STATUS.CEDED_NOTRACE], 'Dar baixa da antecipação no Dealer', 'orange'),
      grp('partes', 'Valor lançado em partes', [STATUS.SPLIT], 'Unificar os lançamentos no Dealer', 'amber'),
      grp('datas', 'Data da venda diferente', [STATUS.DATE_DIFF], 'Corrigir a data de emissão no Dealer', 'amber'),
      grp('parcelas', 'Parcelamento diferente', [STATUS.PARCEL_DIFF], 'Corrigir a quantidade de parcelas no Dealer', 'amber'),
      grp('possivel', 'Possível combinação', [STATUS.POSSIBLE, STATUS.POSSIBLE_AMB], 'Validar o vínculo', 'amber'),
      grp('depois', 'Vendas depois de ' + after, [STATUS.AFTER], 'Aguardar processamento da Cielo', 'gray'),
      grp('antes', 'Vencidas antes de ' + before, [STATUS.BEFORE], 'Verificar se a Cielo já pagou e dar baixa', 'red'),
      grp('sem', 'Sem correspondência', [STATUS.NONE], 'Investigar', 'red')
    ].filter(function (l) { return l.count; });
    concL.statuses = [STATUS.OK, STATUS.OK_DIFF, STATUS.OK_NSU];
    var explSum = { label: 'Soma das explicações', valor: sum(explain, function (l) { return l.valor; }), saldo: sum(explain, function (l) { return l.saldo; }) };
    var residual = { valor: diffL.valor - explSum.valor, saldo: diffL.saldo - explSum.saldo };

    var cieloOnly = sep.livre.filter(function (c) { return c.status === STATUS.CIELO_ONLY; });
    var concCieloGross = sum(conc, function (d) { return d.match.gross; });
    var cieloSide = {
      livreGross: sum(sep.livre, function (c) { return c.gross; }),
      livreNet: sum(sep.livre, function (c) { return c.net; }),
      concDealer: concL.valor,
      concCielo: concCieloGross,
      concCieloNet: sum(conc, function (d) { return d.match.net; }),
      concDiff: concL.valor - concCieloGross,
      possibleCielo: sum(sel([STATUS.POSSIBLE, STATUS.POSSIBLE_AMB, STATUS.DATE_DIFF, STATUS.SPLIT]), function (d) { return d.match ? d.match.gross : 0; }) +
        sum(sep.livre.filter(function (c) { return c.status === STATUS.PARCEL_DIFF; }), function (c) { return c.gross; }),
      onlyCount: cieloOnly.length,
      onlyGross: sum(cieloOnly, function (c) { return c.gross; })
    };

    var all = cielo.rows;
    var step1 = {
      cieloCount: all.length,
      cieloGross: sum(all, function (r) { return r.gross; }),
      cieloNet: sum(all, function (r) { return r.net; }),
      cieloTotal: cielo.total,
      dealerCount: D.length,
      dealerValor: total.valor,
      dealerSaldo: total.saldo,
      dealerFrom: D.reduce(function (a, d) { return d.emissao !== null && (a === null || d.emissao < a) ? d.emissao : a; }, null),
      dealerTo: D.reduce(function (a, d) { return d.emissao !== null && (a === null || d.emissao > a) ? d.emissao : a; }, null),
      cieloSaleFrom: all.reduce(function (a, r) { return r.kind === 'venda' && r.saleDate !== null && (a === null || r.saleDate < a) ? r.saleDate : a; }, null),
      lastSaleDate: cielo.lastSaleDate,
      paymentStart: cielo.paymentStart,
      filterEnd: cielo.filterEnd
    };
    var step2 = {
      livre: { count: sep.livre.length, gross: sum(sep.livre, function (r) { return r.gross; }), net: sum(sep.livre, function (r) { return r.net; }) },
      cedidas: { count: sep.cedidas.length, gross: sum(sep.cedidas, function (r) { return r.gross; }), net: sum(sep.cedidas, function (r) { return r.net; }) },
      excluidos: { count: sep.excluidos.length, gross: sum(sep.excluidos, function (r) { return r.gross; }), net: sum(sep.excluidos, function (r) { return r.net; }) },
      urWithCession: sep.urWithCession, urClosed: sep.urClosed, openUr: sep.openUr
    };
    return {
      step1: step1, step2: step2, layers: rec.layers, byStatus: byStatus, tolerance: rec.tolerance,
      bridge: { total: total, conc: concL, diff: diffL, explain: explain, explSum: explSum, residual: residual },
      cieloSide: cieloSide,
      pending: D.length - conc.length
    };
  }

  function run(cieloMatrix, dealerMatrix, opts) {
    var cielo = parseCielo(cieloMatrix);
    var dealer = parseDealer(dealerMatrix);
    var sep = separateCessions(cielo);
    var rec = reconcile(cielo, dealer, sep, opts || {});
    var summary = summarize(cielo, dealer, sep, rec);
    return { cielo: cielo, dealer: dealer, sep: sep, summary: summary };
  }

  var api = {
    STATUS: STATUS, STATUS_ORDER: STATUS_ORDER,
    sheetMatrix: sheetMatrix, parseCielo: parseCielo, parseDealer: parseDealer,
    separateCessions: separateCessions, reconcile: reconcile, summarize: summarize, run: run,
    util: { toCents: toCents, toDate: toDate, dateBR: dateBR, moneyBR: moneyBR, normAuth: normAuth, brand: brand }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.CieloDealer = api;
})(typeof window !== 'undefined' ? window : this);

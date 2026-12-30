(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var CD = window.CieloDealer, S = CD.STATUS, U = CD.util;
  var files = { cielo: null, dealer: null };
  var result = null;

  /* ---------------- formatação ---------------- */
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(c) { return c == null ? '' : U.moneyBR(c); }
  function num(c) { return c == null ? '' : (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function dt(t) { return t == null ? '' : U.dateBR(t); }
  function int(n) { return Number(n || 0).toLocaleString('pt-BR'); }
  function tagClass(s) {
    if (!s) return 'gray';
    if (s === S.OK || s === S.OK_NSU) return 'ok';
    if (s === 'Antecipada (removida do confronto)') return 'gray';
    if (s === S.VALUE_DIFF) return 'red';
    if (s === S.OK_DIFF || s.indexOf('Possível') === 0) return 'amber';
    if (s.indexOf('ntecipad') !== -1) return 'orange';
    if (s === S.CIELO_ONLY) return 'blue';
    if (s.indexOf('Só no Dealer') === 0) return 'red';
    return 'gray';
  }
  function tag(s) { return '<span class="tag ' + tagClass(s) + '">' + esc(s) + '</span>'; }
  function showError(msg) { var b = $('errorBox'); b.textContent = msg; b.classList.remove('hidden'); }
  function clearMsgs() { $('errorBox').classList.add('hidden'); $('warningBox').classList.add('hidden'); }
  function showWarning(list) { if (!list.length) return; var b = $('warningBox'); b.textContent = list.join('\n'); b.classList.remove('hidden'); }

  /* ---------------- arquivos ---------------- */
  function bindFile(inputId, which, nameId, boxId) {
    $(inputId).addEventListener('change', function () {
      var f = this.files && this.files[0];
      files[which] = f || null;
      $(nameId).textContent = f ? f.name : (which === 'cielo' ? 'Recebíveis Detalhado – Lançamentos' : 'Títulos de cartão em aberto');
      $(boxId).classList.toggle('loaded', !!f);
      $('runBtn').disabled = !(files.cielo && files.dealer);
      if (files.cielo && files.dealer && result) run();
    });
  }
  bindFile('cdCieloFile', 'cielo', 'cieloName', 'cieloBox');
  bindFile('cdDealerFile', 'dealer', 'dealerName', 'dealerBox');

  function readMatrix(file) {
    return file.arrayBuffer().then(function (buf) {
      var wb = XLSX.read(buf, { type: 'array', cellDates: false });
      if (!wb.SheetNames.length) throw new Error(file.name + ': o arquivo não possui abas.');
      return CD.sheetMatrix(XLSX, wb.Sheets[wb.SheetNames[0]]);
    });
  }
  function tolerance() {
    var s = $('tolInput').value.trim().replace(/\s|R\$/g, '');
    if (s.indexOf(',') !== -1) s = s.replace(/\./g, '').replace(',', '.');
    var n = Number(s);
    return isFinite(n) && n >= 0 ? n : null;
  }

  function run() {
    clearMsgs();
    var tol = tolerance();
    if (tol === null) { showError('Tolerância inválida. Use um valor como 1,00.'); return; }
    if (typeof XLSX === 'undefined') { showError('Leitor de Excel não carregado. Verifique a conexão e atualize a página.'); return; }
    $('runBtn').disabled = true; $('runBtn').textContent = 'Processando…';
    resetVisibleRows();
    Promise.all([readMatrix(files.cielo), readMatrix(files.dealer)]).then(function (m) {
      result = CD.run(m[0], m[1], { tolerance: tol });
      render();
      $('results').classList.remove('hidden');
      var w = result.cielo.warnings.slice();
      if (result.summary.step2.openUr.length) w.push(result.summary.step2.openUr.length + ' UR(s) com cessão não fecharam pelo valor. Confira na Etapa 2.');
      showWarning(w);
    }).catch(function (e) {
      result = null; $('results').classList.add('hidden');
      showError(e && e.message ? e.message : String(e));
    }).then(function () {
      $('runBtn').disabled = !(files.cielo && files.dealer); $('runBtn').textContent = 'Executar confronto';
    });
  }
  $('runBtn').addEventListener('click', run);
  $('tolInput').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !$('runBtn').disabled) run(); });

  /* ---------------- renderização ---------------- */
  var filter = null; // { label, statuses } aplicado pelo resumo
  var detailActive = false; // Nenhum título aparece até uma escolha explícita
  var visibleDetailRows = 50;
  function resetVisibleRows() { visibleDetailRows = 50; }
  function sumOf(list, k) { return list.reduce(function (a, d) { return a + d[k]; }, 0); }
  function kv(title, rows) {
    return '<caption>' + esc(title) + '</caption><tbody>' + rows.map(function (r) {
      return '<tr><td>' + esc(r[0]) + '</td><td class="num">' + esc(r[1]) + '</td></tr>';
    }).join('') + '</tbody>';
  }

  function render() {
    var s = result.summary, s1 = s.step1, s2 = s.step2, b = s.bridge, cs = s.cieloSide, D = result.dealer.rows;

    // Resultado: resumo sem percentuais, linhas abertas somente quando solicitado.
    $('bTotalV').textContent = money(b.total.valor);
    $('bConcV').textContent = money(b.conc.valor);
    $('bDiffV').textContent = money(b.diff.valor);
    var preferred = ['cedidos','sem','antes','depois','partes','datas','parcelas','valor','possivel'];
    var groups = b.explain.slice().sort(function (a,z) {
      return preferred.indexOf(a.id)-preferred.indexOf(z.id);
    });
    var getTone = function (l) {
      return l.id === 'sem' || l.id === 'valor' || l.id === 'antes' ? 'red'
        : l.id === 'possivel' || l.id === 'partes' || l.id === 'parcelas' ? 'amber'
        : l.id === 'cedidos' ? 'orange' : 'gray';
    };
    $('explain').innerHTML = groups.map(function (l) {
      return '<button type="button" class="cd-result-item cd-group-btn" data-group="'+esc(l.id)+'"'+
        ' aria-pressed="false" aria-label="Exibir títulos: '+esc(l.label)+' ('+int(l.count)+')">'+
        '<span class="cd-item-name">'+esc(l.label)+'</span>'+
        '<span class="cd-item-count">'+int(l.count)+'</span>'+
        '<strong class="cd-item-value">'+money(l.valor)+'</strong>'+
        '<span class="cd-item-arrow" aria-hidden="true">›</span></button>';
    }).join('');
    var correctResidual=b.residual.valor===0 && b.residual.saldo===0;
    $('bSum').innerHTML='Soma '+money(b.explSum.valor)+' · '+(correctResidual ?
      'diferença 100% explicada' :
      'resíduo a verificar: '+money(b.residual.valor)+' · saldo '+money(b.residual.saldo));
    $('bSum').className=correctResidual?'cd-residual-ok':'cd-residual-bad';

    // Conferências mantidas nos detalhes técnicos, sem a faixa de indicadores do resumo.
    var totOk = s1.cieloTotal && s1.cieloTotal.gross != null ? (s1.cieloTotal.gross === s1.cieloGross && (s1.cieloTotal.net == null || s1.cieloTotal.net === s1.cieloNet)) : null;
    var urOk = s2.urClosed === s2.urWithCession;

    // Indicadores do painel
    var conc = D.filter(function (d) { return b.conc.statuses.indexOf(d.status) !== -1; });
    var pend = D.filter(function (d) { return conc.indexOf(d) === -1; });
    $('kpiOk').textContent = int(conc.length); $('kpiOkV').textContent = money(sumOf(conc, 'valor'));
    $('kpiPending').textContent = int(pend.length); $('kpiPendingV').textContent = money(sumOf(pend, 'valor'));
    $('kpiCieloOnly').textContent = int(cs.onlyCount); $('kpiTotal').textContent = int(D.length); $('kpiTotalV').textContent = money(sumOf(D, 'valor'));

    // Etapa 1
    $('sum1').innerHTML = 'Cielo ' + int(s1.cieloCount) + ' lançamentos · Dealer ' + int(s1.dealerCount) + ' títulos' +
      (totOk === null ? '' : ' · <span class="' + (totOk ? 'ok' : 'bad') + '">' + (totOk ? '✓ totalizador' : 'totalizador não confere') + '</span>');
    $('s1Cielo').innerHTML = kv('Cielo', [
      ['Lançamentos', int(s1.cieloCount)], ['Valor bruto', money(s1.cieloGross)], ['Valor líquido', money(s1.cieloNet)],
      ['Totalizador do relatório', s1.cieloTotal ? money(s1.cieloTotal.gross) + ' / ' + money(s1.cieloTotal.net) : '—'],
      ['Vendas', dt(s1.cieloSaleFrom) + ' a ' + dt(s1.lastSaleDate)], ['Pagamentos', dt(s1.paymentStart) + (s1.filterEnd != null ? ' a ' + dt(s1.filterEnd) : '')]]);
    $('s1Dealer').innerHTML = kv('Dealer', [
      ['Títulos', int(s1.dealerCount)], ['Valor', money(s1.dealerValor)], ['Saldo', money(s1.dealerSaldo)],
      ['Baixas parciais', money(s1.dealerValor - s1.dealerSaldo)], ['Emissões', dt(s1.dealerFrom) + ' a ' + dt(s1.dealerTo)]]);

    // Etapa 2
    var g = [['Parcelas livres', s2.livre, 'Base do confronto'], ['Parcelas cedidas', s2.cedidas, 'Removidas (vendidas para a instituição)'], ['Cessões, cancelamentos e compensações', s2.excluidos, 'Removidos']];
    $('s2Body').innerHTML = g.map(function (x) {
      return '<tr><td>' + esc(x[0]) + '</td><td class="num">' + int(x[1].count) + '</td><td class="num">' + num(x[1].gross) + '</td><td class="num">' + num(x[1].net) + '</td><td class="note">' + esc(x[2]) + '</td></tr>';
    }).join('') + '<tr class="total"><td>Total do relatório Cielo</td><td class="num">' + int(s2.livre.count + s2.cedidas.count + s2.excluidos.count) + '</td><td class="num">' +
      num(s2.livre.gross + s2.cedidas.gross + s2.excluidos.gross) + '</td><td class="num">' + num(s2.livre.net + s2.cedidas.net + s2.excluidos.net) + '</td><td></td></tr>' +
      (s2.openUr.length ? s2.openUr.map(function (u) { return '<tr><td colspan="5" class="diffcell">UR não fecha: ' + esc(u.ur) + ' · cedido ' + money(u.ceded) + ' · localizado ' + money(u.found) + '</td></tr>'; }).join('') : '');
    $('sum2').innerHTML = int(s2.livre.count) + ' livres · ' + int(s2.cedidas.count) + ' cedidas' +
      (s2.urWithCession ? ' · <span class="' + (urOk ? 'ok' : 'bad') + '">' + s2.urClosed + '/' + s2.urWithCession + ' URs fecham</span>' : '');

    // Etapa 3
    var tolTxt = money(s.tolerance);
    var crit = { 1: 'TituloNumeroParcela = autorização + parcela', 1.5: 'Mesma autorização, parcela, data e bandeira · soma dos títulos = valor da Cielo', 2: 'TituloNumeroParcela na base cedida', 3: 'NSU · data exata · bandeira · parcela · valor ± ' + tolTxt,
      4: 'Autorização/NSU · parcela · bandeira · valor ± ' + tolTxt + ' · data da venda diferente (até 5 dias)',
      5: 'Data exata · bandeira · total da venda ± ' + tolTxt + ' (pela autorização/NSU ou, sem chave, quando só uma venda fecha)',
      6: 'Data exata · bandeira · parcela · valor ± ' + tolTxt, 7: 'Data exata · bandeira · parcela · valor ± ' + tolTxt + ' (cedidas)', 8: 'Mesma venda de parcelas antecipadas (título no Dealer ou autorização na Cielo) · parcela paga antes do relatório', 9: 'Cartão de crédito sem nenhum registro da venda no relatório Cielo · tratado como antecipado' };
    var found = s.layers.reduce(function (a, l) { return a + l.count; }, 0);
    $('s3Body').innerHTML = s.layers.map(function (l) {
      return '<tr><td>' + (l.n === 1.5 ? '1b' : l.n) + ' · ' + esc(l.name) + '</td><td class="note">' + esc(crit[l.n]) + '</td><td class="num">' + int(l.count) + '</td><td class="num">' + num(l.valor) + '</td></tr>';
    }).join('') + '<tr class="total"><td>Localizadas</td><td></td><td class="num">' + int(found) + '</td><td class="num">' + num(s.layers.reduce(function (a, l) { return a + l.valor; }, 0)) + '</td></tr>';
    $('sum3').textContent = int(found) + ' de ' + int(D.length) + ' parcelas do Dealer localizadas na Cielo';

    // Etapa 4
    var rc = function (cls, label, gv, nv) { return '<tr class="' + cls + '"><td>' + esc(label) + '</td><td class="num">' + (gv == null ? '' : money(gv)) + '</td><td class="num">' + (nv == null ? '' : money(nv)) + '</td></tr>'; };
    $('s4Body').innerHTML = rc('total', 'Parcelas livres da Cielo', cs.livreGross, cs.livreNet) +
      rc('', '(−) Conciliadas com o Dealer', cs.concCielo, cs.concCieloNet) +
      (cs.possibleCielo ? rc('', '(−) Possível combinação', cs.possibleCielo, null) : '') +
      rc('total', 'Só na Cielo (' + cs.onlyCount + ')', cs.onlyGross, null) +
      rc('', 'Diferença de valor nas conciliadas (Dealer − Cielo)', cs.concDiff, null) +
      rc('', 'Taxa MDR das conciliadas', cs.concCielo - cs.concCieloNet, null);
    $('sum4').textContent = int(cs.onlyCount) + ' só na Cielo · diferença de valor ' + money(cs.concDiff);

    setFilter(null, null, false);
  }

  /* ---------------- cards como filtro ---------------- */
  function setFilter(f, el, activate) {
    filter = f;
    detailActive = !!activate;
    Array.prototype.forEach.call(document.querySelectorAll('.kcard,.cd-group-btn'), function (c) {
      var selected = !!el && c === el;
      c.classList.toggle('is-on', selected);
      c.setAttribute('aria-pressed', String(selected));
    });
    view = 'dealer';
    $('baseSel').value = 'dealer';
    $('searchInput').value = '';
    $('statusSel').value = '';
    detailStates.dealer = { filters: {}, sort: -1, direction: 1 };
    resetVisibleRows();
    fillStatusFilter();
    buildDetailHead();
    buildColumnFilterFields();
    renderDetail();
  }
  document.addEventListener('click', function (e) {
    if (!result) return;
    var b = result.summary.bridge;
    var card = e.target.closest('.kcard,.cd-group-btn');
    if (!card) return;
    if (card.classList.contains('is-on')) { setFilter(null, null, false); return; }
    var f = null, k = card.getAttribute('data-filter');
    if (card.classList.contains('cd-group-btn')) { var l = b.explain.filter(function (x) { return x.id === card.getAttribute('data-group'); })[0]; if (!l) return; f = { label: l.label, statuses: l.statuses }; }
    else if (k === 'conciliados') f = { label: 'Conciliados', statuses: b.conc.statuses };
    else if (k === 'pendentes') f = { label: 'Diferença a explicar', statuses: CD.STATUS_ORDER.filter(function (x) { return b.conc.statuses.indexOf(x) === -1; }) };
    setFilter(f, card, true);
    $('detalhe').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  /* ---------------- detalhe ---------------- */
  var view = 'dealer';
  var SHORT = {};
  SHORT[S.OK] = 'Conciliado'; SHORT[S.OK_DIFF] = 'Conciliado (tolerância)'; SHORT[S.VALUE_DIFF] = 'Divergência de valor'; SHORT[S.OK_NSU] = 'Conciliado pelo NSU';
  SHORT[S.POSSIBLE] = 'Possível combinação'; SHORT[S.PARCEL_DIFF] = 'Parcelamento diferente'; SHORT[S.DATE_DIFF] = 'Data da venda diferente'; SHORT[S.SPLIT] = 'Valor em partes'; SHORT[S.POSSIBLE_AMB] = 'Possível (ambígua)';
  SHORT[S.CEDED] = 'Antecipado · pela chave'; SHORT[S.CEDED_POSSIBLE] = 'Antecipado · pelo valor'; SHORT[S.CEDED_SALE] = 'Antecipado · parcela anterior'; SHORT[S.CEDED_NOTRACE] = 'Antecipado · sem registro na Cielo';
  SHORT[S.AFTER] = 'Venda após o relatório'; SHORT[S.BEFORE] = 'Vencida antes do relatório'; SHORT[S.NONE] = 'Sem correspondência';
  SHORT[S.CIELO_ONLY] = 'Só na Cielo'; SHORT['Antecipada (removida do confronto)'] = 'Antecipada';
  function dot(s) { return '<span class="dot ' + tagClass(s) + '" title="' + esc(s) + '">' + esc(SHORT[s] || s) + '</span>'; }
  var VIEWS = {
    dealer: {
      rows: function () { return result.dealer.rows; },
      cols: [
        ['Status', function (d) { return dot(d.status); }, function (d) { return d.status; }],
        ['Nº/Parcela', function (d) { return esc(d.numeroParcela); }],
        ['Emissão', function (d) { return dt(d.emissao); }],
        ['Vencimento', function (d) { return dt(d.venc); }],
        ['Bandeira', function (d) { return esc(d.bandeira + (d.debito ? ' débito' : '')); }],
        ['Valor', function (d) { return num(d.valor); }, null, 'valor'],
        ['Saldo', function (d) { return num(d.saldo); }, null, 'saldo'],
        ['Cielo (autorização · parcela)', function (d) {
          if (d.status === S.CEDED_NOTRACE) return '<span title="'+esc(d.criterio||'')+'">sem registro no relatório</span>';
          if (!d.match && d.saleRef) return '<span title="'+esc(d.criterio||'')+'">'+esc(d.saleRef.aut||'')+' · antes do relatório</span>';
          var m=d.match || (d.group && d.group.rows && d.group.rows[0]) || d.splitOf;
          if (!m) return '';
          var parc=d.group ? (d.group.cieloParcels+'× '+num(d.group.cieloValue)) :
            (m.parcRaw ? m.parcRaw+(m.totalParc?'/'+m.totalParc:'') : '');
          return '<span title="'+esc(d.criterio||'')+'">'+esc(m.aut||'')+(parc?' · '+esc(parc):'')+'</span>';
        }],
        ['Bruto Cielo', function (d) { return d.match ? num(d.match.gross) : ''; }, null, 'cielo'],
        ['Diferença', function (d) { if (!d.match) return ''; var x=d.valor-d.match.gross; return x ? '<span class="diffcell">'+num(x)+'</span>' : num(0); }, null, 'diff']
      ],
      text: function (d) { return [d.codigo, d.numeroParcela, d.depto, d.vendedor, num(d.valor), d.match ? d.match.aut + ' ' + d.match.nsu : ''].join(' '); }
    },
    livre: cieloView(function () { return result.sep.livre; }),
    cedidas: cieloView(function () { return result.sep.cedidas; }),
    excluidos: {
      rows: function () { return result.sep.excluidos; },
      cols: [
        ['Tipo de lançamento', function (c) { return esc(c.tipo); }, function (c) { return c.tipo; }],
        ['Lançamento', function (c) { return dt(c.launchDate); }],
        ['Pagamento', function (c) { return dt(c.payDate); }],
        ['Bandeira', function (c) { return esc(c.bandeira); }],
        ['Bruto', function (c) { return num(c.gross); }, null, 'gross'],
        ['Líquido', function (c) { return num(c.net); }, null, 'net'],
        ['Negociação', function (c) { return esc(c.negDate + (c.negId ? ' · ' + c.negId : '')); }],
        ['Descrição', function (c) { return esc(c.descricao); }]
      ],
      text: function (c) { return [c.tipo, c.negId, c.descricao, num(c.gross)].join(' '); }
    }
  };
  function cieloView(src) {
    return {
      rows: src,
      cols: [
        ['Status', function (c) { return dot(c.status); }, function (c) { return c.status; }],
        ['Autorização', function (c) { return esc(c.aut); }],
        ['Parcela', function (c) { return esc(c.parcRaw + (c.totalParc ? '/' + c.totalParc : '')); }],
        ['Venda', function (c) { return dt(c.saleDate) + (c.hora ? ' ' + esc(c.hora) : ''); }],
        ['Pagamento', function (c) { return dt(c.payDate); }],
        ['Bandeira', function (c) { return esc(c.bandeira); }],
        ['Bruto', function (c) { return num(c.gross); }, null, 'gross'],
        ['Líquido', function (c) { return num(c.net); }, null, 'net'],
        ['NSU', function (c) { return esc(c.nsu); }],
        ['Título Dealer', function (c) { return c.matchedBy ? esc(c.matchedBy.numeroParcela) : ''; }]
      ],
      text: function (c) { return [c.aut, c.nsu, c.saleId, num(c.gross), c.matchedBy ? c.matchedBy.numeroParcela : ''].join(' '); }
    };
  }
  function baseRows() {
    var v = VIEWS[view], rows = v.rows();
    if (view === 'dealer' && filter) rows = rows.filter(function (d) { return filter.statuses.indexOf(d.status) !== -1; });
    return rows;
  }
  function fillStatusFilter() {
    var v = VIEWS[view], rows = baseRows(), keyFn = v.cols[0][2], counts = {};
    rows.forEach(function (r) { var k = keyFn(r); counts[k] = (counts[k] || 0) + 1; });
    var keys = Object.keys(counts).sort(function (a, b) {
      var ia = CD.STATUS_ORDER.indexOf(a), ib = CD.STATUS_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    });
    var label = view === 'dealer' && filter ? filter.label : 'Todos os status';
    $('statusSel').innerHTML = '<option value="">' + esc(label) + ' (' + rows.length + ')</option>' + keys.map(function (k) { return '<option value="' + esc(k) + '">' + esc(k) + ' (' + counts[k] + ')</option>'; }).join('');
  }

  /* Filtros por coluna e ordenação preservados em cada aba. */
  var detailStates = {
    dealer: { filters: {}, sort: -1, direction: 1 },
    livre: { filters: {}, sort: -1, direction: 1 },
    cedidas: { filters: {}, sort: -1, direction: 1 },
    excluidos: { filters: {}, sort: -1, direction: 1 }
  };
  function normalDetail(v) {
    return String(v == null ? '' : v).normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }
  function plainDetail(html) {
    return String(html == null ? '' : html).replace(/<[^>]*>/g, ' ')
      .replace(/&(?:amp|lt|gt|quot|#39);/g, function (s) {
        return { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }[s] || s;
      }).replace(/\s+/g, ' ').trim();
  }
  function detailRaw(r,i) {
    if (view === 'dealer') {
      switch(i) {
        case 0: return SHORT[r.status] || r.status;
        case 1: return r.numeroParcela;
        case 2: return r.emissao;
        case 3: return r.venc;
        case 4: return r.bandeira + (r.debito ? ' débito' : '');
        case 5: return r.valor;
        case 6: return r.saldo;
        case 7: return r.match ? (r.match.aut+' '+r.match.parcRaw) : r.group ? r.group.rows[0].aut : r.splitOf ? r.splitOf.aut : r.saleRef ? r.saleRef.aut : '';
        case 8: return r.match ? r.match.gross : null;
        case 9: return r.match ? r.valor - r.match.gross : null;
      }
    }
    if (view === 'excluidos')
      return [r.tipo,r.launchDate,r.payDate,r.bandeira,r.gross,r.net,r.negDate,r.descricao][i];
    return [SHORT[r.status] || r.status,r.aut,r.parcRaw,r.saleDate,r.payDate,
      r.bandeira,r.gross,r.net,r.nsu,r.matchedBy ? r.matchedBy.numeroParcela : ''][i];
  }
  function detailSortCompare(a,b) {
    var state=detailStates[view],i=state.sort;
    if(i<0)return 0;
    var x=detailRaw(a,i),y=detailRaw(b,i);
    var ex=x==null||x==='',ey=y==null||y==='';
    if(ex||ey)return ex===ey?0:(ex?1:-1);
    if(typeof x==='number'&&typeof y==='number')return (x-y)*state.direction;
    return String(x).localeCompare(String(y),'pt-BR',{numeric:true,sensitivity:'base'})*state.direction;
  }
  function columnSearch(r,i,col) {
    return normalDetail(plainDetail(col[1](r))+' '+(detailRaw(r,i)??'')+
      (i===0&&r.status?' '+r.status:''));
  }
  function buildDetailHead(){
    var v=VIEWS[view],state=detailStates[view],isNum=function(c){return !!c[3];};
    $('detailHead').innerHTML='<tr class="cd-sort-head">'+v.cols.map(function(c,i){
      return '<th scope="col"'+(isNum(c)?' class="num"':'')+' data-detail-col="'+i+'">'+
        '<button type="button" class="cd-sort-btn" data-sort-col="'+i+'" aria-label="Ordenar por '+esc(c[0])+'">'+
        '<span>'+esc(c[0])+'</span><span class="cd-sort-arrow" aria-hidden="true">↕</span></button></th>';
    }).join('')+'</tr>';
    $('detailHead').dataset.view=view;
  }

  function buildColumnFilterFields() {
    var v = VIEWS[view], state = detailStates[view];
    $('columnFilterFields').innerHTML = v.cols.map(function (c, i) {
      return '<label class="cd-column-field"><span>' + esc(c[0]) + '</span>' +
        '<input type="search" data-filter-col="' + i + '" value="' + esc(state.filters[i] || '') +
        '" autocomplete="off" placeholder="Pesquisar" aria-label="Filtrar por ' + esc(c[0]) + '"></label>';
    }).join('');
    $('columnFilterFields').dataset.view = view;
  }
  function updateActiveFilterBadge() {
    var count = Object.keys(detailStates[view].filters).filter(function (k) {
      return normalDetail(detailStates[view].filters[k]) !== '';
    }).length;
    $('activeFilterCount').textContent = count ? '(' + count + ')' : '';
    $('toggleColumnFilters').classList.toggle('has-filters', !!count);
  }

  function updateDetailSort(){
    var state=detailStates[view];
    Array.prototype.forEach.call($('detailHead').querySelectorAll('[data-detail-col]'),function(th){
      var i=Number(th.getAttribute('data-detail-col')),active=i===state.sort;
      th.setAttribute('aria-sort',active?(state.direction===1?'ascending':'descending'):'none');
      var b=th.querySelector('button'),symbol=th.querySelector('.cd-sort-arrow');
      if(b)b.setAttribute('aria-label','Ordenar por '+VIEWS[view].cols[i][0]+
        (active?' ('+(state.direction===1?'crescente':'decrescente')+')':''));
      if(symbol)symbol.textContent=active?(state.direction===1?'↑':'↓'):'↕';
    });
  }

  function renderDetail() {
    if (!result) return;
    $('detailTableWrap').hidden = !detailActive;
    $('detailPageControls').hidden = !detailActive;
    $('detailEmpty').hidden = detailActive;
    $('detailSelection').hidden = !detailActive;
    if (!detailActive) {
      $('detailBody').innerHTML = '';
      $('detailFoot').innerHTML = '';
      $('detailCount').textContent = '';
      $('detailPageInfo').textContent = '';
      $('detailShowMore').hidden = true;
      $('detailSelection').textContent = '';
      return;
    }
    $('detailSelection').textContent = view === 'dealer'
      ? (filter ? filter.label : 'Títulos do Dealer')
      : $('baseSel').options[$('baseSel').selectedIndex].text;
    var v=VIEWS[view],state=detailStates[view],st=$('statusSel').value,q=normalDetail($('searchInput').value);
    var active=Object.keys(state.filters).filter(function(k){return normalDetail(state.filters[k])!=='';});
    var rows=baseRows().filter(function(r){
      if(st&&v.cols[0][2](r)!==st)return false;
      if(q&&normalDetail(v.text(r)).indexOf(q)===-1)return false;
      return active.every(function(k){
        return columnSearch(r,Number(k),v.cols[Number(k)]).indexOf(normalDetail(state.filters[k]))!==-1;
      });
    });
    if(state.sort!==-1)rows.sort(detailSortCompare);
    var isNum=function(c){return !!c[3];};
    if($('detailHead').dataset.view!==view)buildDetailHead();
    if($('columnFilterFields').dataset.view!==view)buildColumnFilterFields();
    updateActiveFilterBadge();
    updateDetailSort();
    var shown=rows.slice(0,visibleDetailRows);
    $('detailBody').innerHTML = shown.map(function (r) {
      return '<tr>' + v.cols.map(function (c) { return '<td' + (isNum(c) ? ' class="num"' : '') + '>' + c[1](r) + '</td>'; }).join('') + '</tr>';
    }).join('');
    $('detailFoot').innerHTML = '<tr>' + v.cols.map(function (c, i) {
      if (i === 0) return '<td>Total · ' + int(rows.length) + '</td>';
      if (!isNum(c)) return '<td></td>';
      var k = c[3], t = rows.reduce(function (a, r) {
        if (k === 'cielo') return a + (r.match ? r.match.gross : 0);
        if (k === 'diff') return a + (r.match ? r.valor - r.match.gross : 0);
        return a + (r[k] || 0);
      }, 0);
      return '<td class="num">' + num(t) + '</td>';
    }).join('') + '</tr>';
    $('detailCount').textContent = int(rows.length) + ' linha' + (rows.length === 1 ? '' : 's');
    $('detailPageInfo').textContent = 'Mostrando '+int(shown.length)+' de '+int(rows.length);
    $('detailShowMore').hidden = shown.length >= rows.length;
  }
  $('baseSel').addEventListener('change',function(){
    if(!result)return;
    view=this.value;
    detailActive = true;
    filter=null;
    Array.prototype.forEach.call(document.querySelectorAll('.kcard,.cd-group-btn'),function(c){
      c.classList.remove('is-on');
      c.setAttribute('aria-pressed', 'false');
    });
    $('searchInput').value='';
    resetVisibleRows();
    fillStatusFilter();renderDetail();
  });
  $('statusSel').addEventListener('change',function(){
    if(!result)return;
    detailActive = true;
    resetVisibleRows();renderDetail();
  });
  $('searchInput').addEventListener('input',function(){
    if(!result)return;
    detailActive = true;
    resetVisibleRows();renderDetail();
  });
  $('detailShowMore').addEventListener('click',function(){
    visibleDetailRows+=50;
    renderDetail();
  });
  $('showAllAndSteps').addEventListener('click',function(){
    if(!result)return;
    setFilter(null, null, true);
    $('searchInput').value='';
    $('statusSel').value='';
    detailStates.dealer={filters:{},sort:-1,direction:1};
    buildDetailHead();buildColumnFilterFields();
    renderDetail();
    $('detalhe').scrollIntoView({behavior:'smooth',block:'start'});
  });
  $('detailHead').addEventListener('click',function(e){
    var b=e.target.closest('[data-sort-col]');if(!b)return;
    var i=Number(b.getAttribute('data-sort-col')),s=detailStates[view];
    if(s.sort===i)s.direction*=-1;
    else{s.sort=i;s.direction=1;}
    resetVisibleRows();renderDetail();
  });
  $('toggleColumnFilters').addEventListener('click', function () {
    var panel=$('columnFilterPanel'), opening=panel.hidden;
    panel.hidden=!opening;
    this.setAttribute('aria-expanded',String(opening));
    this.classList.toggle('is-open',opening);
    if(opening&&$('columnFilterFields').dataset.view!==view)buildColumnFilterFields();
  });
  $('columnFilterFields').addEventListener('input',function(e){
    var input=e.target.closest('[data-filter-col]');if(!input)return;
    if(!result)return;
    detailStates[view].filters[Number(input.getAttribute('data-filter-col'))]=input.value;
    detailActive = true;
    resetVisibleRows();renderDetail(); // Não recriar os campos: conserva foco durante a digitação.
  });
  $('clearDetailFilters').addEventListener('click',function(){
    detailStates[view]={filters:{},sort:-1,direction:1};
    $('statusSel').value='';$('searchInput').value='';
    filter = null;
    detailActive = false;
    Array.prototype.forEach.call(document.querySelectorAll('.kcard,.cd-group-btn'),function(c){
      c.classList.remove('is-on');
      c.setAttribute('aria-pressed','false');
    });
    resetVisibleRows();fillStatusFilter();buildDetailHead();buildColumnFilterFields();renderDetail();
  });

  /* ---------------- exportação ---------------- */
  var MONEY_FMT = '#,##0.00;-#,##0.00';
  function xm(c) { return c == null ? null : { t: 'n', v: c / 100, z: MONEY_FMT }; }
  function xd(t) { return t == null ? null : { t: 'n', v: t / 86400000 + 25569, z: 'dd/mm/yyyy' }; }
  function sheet(aoa, widths) {
    var ws = XLSX.utils.aoa_to_sheet(aoa.map(function (r) { return r.map(function (v) { return v === undefined ? null : v; }); }));
    ws['!cols'] = widths.map(function (w) { return { wch: w }; });
    return ws;
  }
  function exportExcel() {
    if (!result) return;
    var s = result.summary, b = s.bridge, cs = s.cieloSide, s1 = s.step1, s2 = s.step2;
    var wb = XLSX.utils.book_new();
    var R = [];
    R.push(['Confronto Cielo × Dealer']);
    R.push(['Arquivo Cielo', files.cielo ? files.cielo.name : '']);
    R.push(['Arquivo Dealer', files.dealer ? files.dealer.name : '']);
    R.push(['Tolerância de valor', xm(s.tolerance), 'Data da venda exata']);
    R.push([]);
    R.push(['Etapa 1 · Leitura', 'Linhas', 'Valor bruto / Valor', 'Valor líquido / Saldo']);
    R.push(['Cielo', s1.cieloCount, xm(s1.cieloGross), xm(s1.cieloNet)]);
    if (s1.cieloTotal) R.push(['Totalizador do relatório Cielo', null, xm(s1.cieloTotal.gross), xm(s1.cieloTotal.net)]);
    R.push(['Dealer', s1.dealerCount, xm(s1.dealerValor), xm(s1.dealerSaldo)]);
    R.push([]);
    R.push(['Etapa 2 · Cessões', 'Linhas', 'Valor bruto', 'Valor líquido', 'Uso']);
    R.push(['Parcelas livres', s2.livre.count, xm(s2.livre.gross), xm(s2.livre.net), 'Base do confronto']);
    R.push(['Parcelas cedidas', s2.cedidas.count, xm(s2.cedidas.gross), xm(s2.cedidas.net), 'Removidas']);
    R.push(['Cessões, cancelamentos e compensações', s2.excluidos.count, xm(s2.excluidos.gross), xm(s2.excluidos.net), 'Removidos']);
    R.push(['URs com cessão que fecham', s2.urClosed + ' de ' + s2.urWithCession]);
    R.push([]);
    R.push(['Etapa 3 · Camadas', 'Parcelas Dealer', 'Valor']);
    s.layers.forEach(function (l) { R.push([l.n + ' · ' + l.name, l.count, xm(l.valor)]); });
    R.push([]);
    R.push(['Etapa 4 · Resultado', 'Parcelas', 'Valor Dealer', 'Saldo Dealer', 'Bruto Cielo']);
    s.byStatus.forEach(function (x) { R.push([x.status, x.count, xm(x.valor), xm(x.saldo), xm(x.cielo)]); });
    if (cs.onlyCount) R.push([S.CIELO_ONLY, cs.onlyCount, null, null, xm(cs.onlyGross)]);
    R.push([]);
    R.push(['Etapa 5 · Ponte entre os totais', 'Parcelas', 'Valor do título', 'Saldo', 'Ação']);
    R.push([b.total.label, b.total.count, xm(b.total.valor), xm(b.total.saldo)]);
    R.push([b.conc.label, b.conc.count, xm(b.conc.valor), xm(b.conc.saldo)]);
    R.push([b.diff.label, null, xm(b.diff.valor), xm(b.diff.saldo)]);
    b.explain.forEach(function (l) { R.push(['   ' + l.label + ' (' + l.count + ')', l.count, xm(l.valor), xm(l.saldo), l.note]); });
    R.push([b.explSum.label, null, xm(b.explSum.valor), xm(b.explSum.saldo)]);
    R.push(['Resíduo não explicado', null, xm(b.residual.valor), xm(b.residual.saldo)]);
    R.push([]);
    R.push(['Lado Cielo', null, 'Valor bruto', 'Valor líquido']);
    R.push(['Parcelas livres da Cielo', null, xm(cs.livreGross), xm(cs.livreNet)]);
    R.push(['(−) Conciliadas com o Dealer', null, xm(cs.concCielo), xm(cs.concCieloNet)]);
    if (cs.possibleCielo) R.push(['(−) Possível combinação', null, xm(cs.possibleCielo)]);
    R.push(['Só na Cielo', cs.onlyCount, xm(cs.onlyGross)]);
    R.push(['Diferença de valor nas conciliadas (Dealer − Cielo)', null, xm(cs.concDiff)]);
    XLSX.utils.book_append_sheet(wb, sheet(R, [58, 14, 18, 18, 46]), 'Resumo');

    var dHead = ['Status', 'Critério', 'TituloCodigo', 'TituloNumeroParcela', 'Emissão', 'Vencimento', 'Bandeira', 'Departamento', 'Vendedor', 'Valor', 'Pago', 'Saldo',
      'Autorização Cielo', 'NSU Cielo', 'Parcela Cielo', 'Total parcelas', 'Data venda Cielo', 'Pagamento Cielo', 'Bruto Cielo', 'Líquido Cielo', 'Diferença (Dealer − Cielo)'];
    var dRow = function (d) {
      var m = d.match;
      return [d.status, d.criterio, d.codigo, d.numeroParcela, xd(d.emissao), xd(d.venc), d.bandeira, d.depto, d.vendedor, xm(d.valor), xm(d.pago), xm(d.saldo),
        m ? m.aut : d.group ? d.group.rows[0].aut : d.splitOf ? d.splitOf.aut : d.saleRef ? d.saleRef.aut : null, m ? m.nsu : d.group ? d.group.rows[0].nsu : d.saleRef ? d.saleRef.nsu : null, m ? m.parcRaw : d.group ? d.group.rows.map(function (c) { return c.parcRaw; }).join(', ') : null, m ? m.totalParc : d.group ? String(d.group.cieloParcels) : null, m ? xd(m.saleDate) : null, m ? xd(m.payDate) : null, m ? xm(m.gross) : null, m ? xm(m.net) : null, m ? xm(d.valor - m.gross) : null];
    };
    var order = function (a, b) { return CD.STATUS_ORDER.indexOf(a.status) - CD.STATUS_ORDER.indexOf(b.status) || (a.emissao - b.emissao) || a.numeroParcela.localeCompare(b.numeroParcela); };
    var D = result.dealer.rows.slice().sort(order);
    var dW = [44, 40, 12, 18, 12, 12, 12, 24, 24, 12, 12, 12, 14, 12, 10, 10, 14, 14, 12, 12, 14];
    XLSX.utils.book_append_sheet(wb, sheet([dHead].concat(D.map(dRow)), dW), 'Confronto');
    var ced = D.filter(function (d) { return d.status === S.CEDED || d.status === S.CEDED_POSSIBLE || d.status === S.CEDED_SALE || d.status === S.CEDED_NOTRACE; });
    XLSX.utils.book_append_sheet(wb, sheet([dHead].concat(ced.map(dRow)), dW), 'Antecipados_Abertos_Dealer');

    var cHead = ['Status', 'Título Dealer', 'Código da autorização', 'Número da parcela', 'Quantidade total de parcelas', 'Data da venda', 'Hora da venda', 'Data de pagamento', 'Bandeira',
      'Valor bruto', 'Taxa/tarifa', 'Valor líquido', 'NSU/DOC', 'Código da venda', 'Estabelecimento', 'Status de pagamento', 'Código da chave UR'];
    var cRow = function (c) {
      return [c.status, c.matchedBy ? c.matchedBy.numeroParcela : null, c.aut, c.parcRaw, c.totalParc, xd(c.saleDate), c.hora, xd(c.payDate), c.bandeira,
        xm(c.gross), xm(c.fee), xm(c.net), c.nsu, c.saleId, c.estab, c.statusPag, c.ur];
    };
    var cW = [44, 16, 14, 10, 10, 12, 8, 12, 12, 12, 10, 12, 10, 22, 13, 16, 40];
    var bySale = function (a, b) { return (a.saleDate - b.saleDate) || a.saleId.localeCompare(b.saleId) || (a.parc - b.parc); };
    XLSX.utils.book_append_sheet(wb, sheet([cHead].concat(result.sep.livre.slice().sort(bySale).map(cRow)), cW), 'Cielo_Livre');
    XLSX.utils.book_append_sheet(wb, sheet([cHead].concat(result.sep.cedidas.slice().sort(bySale).map(cRow)), cW), 'Cielo_Cedidas');
    var eHead = ['Tipo de lançamento', 'Data do lançamento', 'Data de pagamento', 'Bandeira', 'Valor bruto', 'Taxa/tarifa', 'Valor líquido', 'Data da negociação', 'Identificação da negociação', 'Instituição (CNPJ)', 'Descrição', 'Código da chave UR'];
    XLSX.utils.book_append_sheet(wb, sheet([eHead].concat(result.sep.excluidos.map(function (c) {
      return [c.tipo, xd(c.launchDate), xd(c.payDate), c.bandeira, xm(c.gross), xm(c.fee), xm(c.net), c.negDate, c.negId, c.negCnpj, c.descricao, c.ur];
    })), [34, 14, 14, 12, 12, 10, 12, 14, 16, 20, 40, 40]), 'Cielo_Excluidos');

    var stamp = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
    XLSX.writeFile(wb, 'Confronto_Cielo_x_Dealer_' + stamp.getFullYear() + p(stamp.getMonth() + 1) + p(stamp.getDate()) + '.xlsx');
  }
  $('exportBtn').addEventListener('click', exportExcel);
  $('exportPdfBtn').addEventListener('click', function () {
    if (!result) return;
    var btn = this, previous = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Gerando PDF...';
    clearMsgs();
    if (!window.CieloDealerPDF || typeof window.CieloDealerPDF.save !== 'function') {
      showError('Gerador de PDF não carregado. Atualize a página e tente novamente.');
      btn.disabled = false;
      btn.textContent = previous;
      return;
    }
    Promise.resolve().then(function () {
      return window.CieloDealerPDF.save({
        result: result,
        cieloFileName: files.cielo ? files.cielo.name : 'Não informado',
        dealerFileName: files.dealer ? files.dealer.name : 'Não informado'
      });
    }).catch(function (err) {
      showError('Não foi possível gerar o PDF: ' + (err && err.message ? err.message : String(err)));
      $('errorBox').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }).then(function () {
      btn.disabled = false;
      btn.textContent = previous;
    });
  });
})();

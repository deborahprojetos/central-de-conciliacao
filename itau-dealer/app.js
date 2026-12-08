(() => {
  'use strict';
  const C = window.ReconcilerCore;
  const state = {
    itauRows: [],
    reconciliation: null,
    view: 'exceptions',
    search: '',
    primaryFile: null,
    pdfReport: null
  };

  const $ = (id) => document.getElementById(id);
  const els = {
    itauFile: $('itauFile'), fileStatus: $('fileStatus'),
    dealerText: $('dealerText'), dealerStatus: $('dealerStatus'), analyzeBtn: $('analyzeBtn'),
    clearBtn: $('clearBtn'), mainMessage: $('mainMessage'), results: $('results'), resultBody: $('resultBody'),
    emptyState: $('emptyState'), rowCount: $('rowCount'), searchInput: $('searchInput'), copyBtn: $('copyBtn'), exportBtn: $('exportBtn')
  };

  function brl(v) {
    if (v === null || v === undefined || !Number.isFinite(v)) return '—';
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);
  }

  function esc(v) {
    return String(v ?? '').replace(/[&<>'"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[ch]));
  }

  function setStatus(el, msg, type = 'muted') {
    el.textContent = msg;
    el.className = 'status-line ' + (type === 'ok' ? 'status-ok' : type === 'error' ? 'status-error' : 'muted');
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const existing = Array.from(document.scripts).find(x => x.src === src);
      if (existing && existing.dataset.loaded === '1') return resolve();
      const el = existing || document.createElement('script');
      if (!existing) {
        el.src = src;
        el.async = true;
        document.head.appendChild(el);
      }
      el.addEventListener('load', () => { el.dataset.loaded = '1'; resolve(); }, { once: true });
      el.addEventListener('error', () => reject(new Error('Falha ao carregar biblioteca externa.')), { once: true });
    });
  }

  async function ensurePdfJs() {
    if (window.pdfjsLib) return;
    const sources = [
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js'
    ];
    for (const src of sources) {
      try { await loadScript(src); if (window.pdfjsLib) return; } catch (_) {}
    }
    throw new Error('Não consegui carregar o leitor de PDF. Verifique a conexão com a internet e recarregue a página.');
  }

  async function ensureTesseract() {
    if (window.Tesseract) return;
    const sources = [
      'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
      'https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js'
    ];
    for (const src of sources) {
      try { await loadScript(src); if (window.Tesseract) return; } catch (_) {}
    }
    throw new Error('O PDF é uma imagem e o módulo OCR não carregou. Verifique a conexão com a internet e tente novamente.');
  }

  function normalizePdfText(value) {
    return String(value ?? '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }

  function groupPdfItemsIntoLines(items) {
    const lines = [];
    const tolerance = 2.5;
    const sorted = items
      .filter(i => String(i.str || '').trim())
      .map(i => ({ text: String(i.str || '').trim(), x: i.transform[4], y: i.transform[5], width: i.width || 0 }))
      .sort((a, b) => b.y - a.y || a.x - b.x);

    for (const item of sorted) {
      let line = lines.find(l => Math.abs(l.y - item.y) <= tolerance);
      if (!line) { line = { y: item.y, parts: [] }; lines.push(line); }
      line.parts.push(item);
    }
    for (const line of lines) {
      line.parts.sort((a,b) => a.x - b.x);
      line.text = line.parts.map(p => p.text).join(' ').replace(/\s+/g, ' ').trim();
    }
    return lines.sort((a,b) => b.y - a.y);
  }

  function findPdfHeaderColumns(lines) {
    for (let i = 0; i < lines.length; i++) {
      const windowLines = lines.slice(i, i + 3);
      const parts = windowLines.flatMap(l => l.parts);
      const allText = normalizePdfText(windowLines.map(l => l.text).join(' '));
      if (!allText.includes('pagador') || !allText.includes('valor') || !(allText.includes('seu numero') || allText.includes('seu n'))) continue;

      const findX = (pred) => {
        const hit = parts.find(p => pred(normalizePdfText(p.text)));
        return hit ? hit.x : null;
      };
      const payeeX = findX(t => t.includes('pagador'));
      const dateX = findX(t => t.includes('data') || t.includes('baixa') || t.includes('liquidacao'));
      const valueX = findX(t => t === 'valor' || t.includes('valor(r$)') || t.startsWith('valor'));
      const yourX = findX(t => t.includes('seu numero') || t === 'seu' || t.startsWith('seu n'));
      if (payeeX !== null && valueX !== null && yourX !== null) return { payeeX, dateX, valueX, yourX };
    }
    return null;
  }

  function pdfCellsByColumns(line, cols) {
    const ordered = [
      { key: 'payee', x: cols.payeeX },
      ...(cols.dateX !== null ? [{ key: 'date', x: cols.dateX }] : []),
      { key: 'value', x: cols.valueX },
      { key: 'yourNumber', x: cols.yourX }
    ].sort((a,b) => a.x - b.x);
    const boundaries = ordered.slice(0, -1).map((c, i) => (c.x + ordered[i+1].x) / 2);
    const cells = { payee: '', date: '', value: '', yourNumber: '' };
    for (const part of line.parts) {
      let idx = boundaries.findIndex(b => part.x < b);
      if (idx < 0) idx = ordered.length - 1;
      const key = ordered[idx].key;
      cells[key] = (cells[key] + ' ' + part.text).trim();
    }
    return cells;
  }

  function parsePdfRow(line, cols) {
    const lineText = line.text.replace(/\s+/g, ' ').trim();
    if (!lineText) return null;
    const normalized = normalizePdfText(lineText);
    if (normalized.includes('pagador') || normalized.includes('seu numero') || normalized.includes('saldo total')) return null;

    let payee = '', date = '', value = NaN, yourNumber = '';
    if (cols) {
      const cells = pdfCellsByColumns(line, cols);
      payee = cells.payee.trim();
      date = C.formatDateBR(cells.date);
      value = C.parseMoneyBR(cells.value);
      const ids = cells.yourNumber.match(/\b\d{6,}\b/g) || [];
      yourNumber = ids.length ? ids[ids.length - 1] : '';
    }

    // Fallback for PDF layouts where the bank flattens the table into plain text.
    if (!yourNumber || !Number.isFinite(value)) {
      const dateMatch = lineText.match(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/);
      const moneyMatches = [...lineText.matchAll(/(?:R\$\s*)?-?[\d.]+,\d{2}\b/g)];
      const idMatches = [...lineText.matchAll(/\b\d{6,}\b/g)]
        .filter(m => !(dateMatch && m.index >= dateMatch.index && m.index <= dateMatch.index + dateMatch[0].length));
      const idMatch = idMatches.length ? idMatches[idMatches.length - 1] : null;
      const moneyMatch = moneyMatches.length ? moneyMatches[moneyMatches.length - 1] : null;
      if (idMatch) yourNumber = idMatch[0];
      if (moneyMatch) value = C.parseMoneyBR(moneyMatch[0]);
      if (dateMatch) date = C.formatDateBR(dateMatch[0]);
      if ((!payee || normalizePdfText(payee).includes('itau')) && dateMatch) payee = lineText.slice(0, dateMatch.index).trim();
      if ((!payee || payee.length < 2) && moneyMatch) payee = lineText.slice(0, moneyMatch.index).trim();
    }

    payee = payee
      .replace(/^(pagador|sacado)\s*:?\s*/i, '')
      .replace(/\s+/g, ' ').trim();
    if (!payee || !yourNumber || !Number.isFinite(value)) return null;
    if (/^(total|subtotal|pagina|data|valor)$/i.test(payee)) return null;
    return { payee, date, value, yourNumber };
  }

  function cleanOcrDigits(value) {
    return String(value ?? '')
      .replace(/[OoQ]/g, '0')
      .replace(/[Il|]/g, '1')
      .replace(/[^0-9]/g, '');
  }

  function cleanOcrPayee(value) {
    return String(value ?? '')
      .replace(/[|_=~]+/g, ' ')
      .replace(/[—–]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeOcrDate(value) {
    const cleaned = String(value ?? '')
      .replace(/[OoQ]/g, '0')
      .replace(/[Il|]/g, '1')
      .replace(/[^0-9/]/g, '');
    return C.formatDateBR(cleaned);
  }

  function parseOcrItauLine(line) {
    const text = String(line ?? '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return null;

    // Layout do relatório “Boletos baixados e liquidados”:
    // Pagador | Vencimento | Data baixa/liquidação | Valor | Carteira | Nosso número | Seu número.
    // Aceita pequenos artefatos do OCR entre as colunas.
    const date = '[0-9OoQIl|]{1,2}\\/[0-9OoQIl|]{1,2}\\/[0-9OoQIl|]{4}';
    const money = '[0-9OoQIl|.]+,[0-9OoQIl|]{2}';
    const num = '[0-9OoQIl|]{2,12}';
    const rx = new RegExp(`^(.*?)\\s+(${date})\\s+(${date})\\s+[|:;]?\\s*(${money})\\s+[|:;]?\\s*(${num})\\s+[|:;]?\\s*(${num})\\s+[|:;]?\\s*(${num})\\b`, 'i');
    const m = text.match(rx);
    if (!m) return null;

    const payee = cleanOcrPayee(m[1]).replace(/^[-:;|\s]+|[-:;|\s]+$/g, '');
    const baixaDate = normalizeOcrDate(m[3]);
    const value = C.parseMoneyBR(m[4].replace(/[OoQ]/g, '0').replace(/[Il|]/g, '1'));
    const yourNumber = cleanOcrDigits(m[7]);

    if (!payee || !baixaDate || !Number.isFinite(value) || yourNumber.length < 6) return null;
    if (/^(pagador|dados|agencia|cnpj|nome do beneficiario)/i.test(payee)) return null;
    return { payee, date: baixaDate, value, yourNumber };
  }

  function parseOcrItauText(text) {
    const raw = String(text ?? '').replace(/\r/g, '');
    const rows = [];

    // 1) Caminho principal: uma linha OCR = uma linha da tabela.
    for (const line of raw.split('\n')) {
      const parsed = parseOcrItauLine(line);
      if (parsed) rows.push(parsed);
    }

    // 2) Fallback: alguns navegadores/Tesseract quebram uma mesma linha da tabela em 2 linhas.
    // Junta apenas blocos curtos consecutivos para evitar misturar registros diferentes.
    if (!rows.length) {
      const parts = raw.split('\n').map(x => x.trim()).filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        for (let span = 2; span <= 3 && i + span <= parts.length; span++) {
          const parsed = parseOcrItauLine(parts.slice(i, i + span).join(' '));
          if (parsed) { rows.push(parsed); i += span - 1; break; }
        }
      }
    }

    // 3) Último fallback: procura registros no texto corrido. É útil quando o OCR devolve
    // poucas quebras de linha, mas preserva a ordem das colunas.
    if (!rows.length) {
      const compact = raw.replace(/\s+/g, ' ').trim();
      const date = '[0-9OoQIl|]{1,2}\\/[0-9OoQIl|]{1,2}\\/[0-9OoQIl|]{4}';
      const money = '[0-9OoQIl|.]+,[0-9OoQIl|]{2}';
      const num = '[0-9OoQIl|]{2,12}';
      const rx = new RegExp(`([A-Za-zÀ-ÿ0-9 .&'()\\/-]{2,80}?)\\s+(${date})\\s+(${date})\\s+[|:;]?\\s*(${money})\\s+[|:;]?\\s*(${num})\\s+[|:;]?\\s*(${num})\\s+[|:;]?\\s*(${num})\\b`, 'gi');
      let m;
      while ((m = rx.exec(compact))) {
        const candidate = parseOcrItauLine(m[0]);
        if (candidate) rows.push(candidate);
      }
    }

    const unique = [];
    const seen = new Set();
    for (const r of rows) {
      const key = `${r.payee}|${r.date}|${r.value}|${r.yourNumber}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(r);
    }
    return unique;
  }

  function preprocessCanvasForOcr(sourceCanvas) {
    const out = document.createElement('canvas');
    out.width = sourceCanvas.width;
    out.height = sourceCanvas.height;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(sourceCanvas, 0, 0);
    const image = ctx.getImageData(0, 0, out.width, out.height);
    const d = image.data;
    // Preto e branco suave aumenta a estabilidade dos números pequenos sem destruir letras finas.
    for (let i = 0; i < d.length; i += 4) {
      const gray = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      const v = gray > 218 ? 255 : gray < 105 ? 0 : Math.round((gray - 105) * 255 / 113);
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(image, 0, 0);
    return out;
  }

  async function createOcrWorker(logger, fileName) {
    const T = window.Tesseract;
    const oem = (T.OEM && T.OEM.LSTM_ONLY) || 1;
    const attempts = [
      {
        workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
        corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.0.0',
        langPath: 'https://tessdata.projectnaptha.com/4.0.0',
        logger
      },
      { logger }
    ];

    let lastErr = null;
    for (let i = 0; i < attempts.length; i++) {
      try {
        setStatus(els.fileStatus, `${fileName}: carregando motor OCR${i ? ' (tentativa alternativa)' : ''}...`);
        const workerPromise = T.createWorker('eng', oem, attempts[i]);
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Tempo excedido ao carregar o motor OCR.')), 180000)
        );
        return await Promise.race([workerPromise, timeoutPromise]);
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error('Não consegui iniciar o OCR do PDF. ' + (lastErr && lastErr.message ? lastErr.message : 'Recarregue a página e tente novamente.'));
  }


  async function parseItauPdfWithWorker(file) {
    const endpoint = window.OCR_WORKER_URL || "https://conciliacao-ocr.projetosdcfb.workers.dev";
    setStatus(els.fileStatus, `${file.name}: enviando PDF para OCR Worker...`);
    const form = new FormData();
    form.append('file', file, file.name);

    const response = await fetch(endpoint, {
      method: 'POST',
      body: form
    });

    if (!response.ok) {
      throw new Error(`Worker OCR retornou erro HTTP ${response.status}.`);
    }

    setStatus(els.fileStatus, `${file.name}: Worker processando resultado OCR...`);
    const data = await response.json();

    const rows = Array.isArray(data.rows) ? data.rows :
                 Array.isArray(data.result) ? data.result :
                 Array.isArray(data.data) ? data.data : [];

    if (!rows.length) {
      throw new Error('Worker OCR concluiu, mas não retornou linhas reconhecidas.');
    }

    setStatus(els.fileStatus, `${file.name}: OCR Worker concluído (${rows.length} registros).`, 'ok');

    return rows.map((r, i) => {
      const parsed = C.parseBankTitle(r.yourNumber || r.seuNumero || r.numero || '');
      return {
        id: 'I' + (i + 1),
        sourceRow: 'PDF OCR Worker',
        payee: r.payee || r.pagador || r.nome || '',
        yourNumber: r.yourNumber || r.seuNumero || r.numero || '',
        note: parsed.note,
        installment: parsed.installment,
        date: r.date || r.data || '',
        value: Number.isFinite(r.value) ? r.value : C.parseMoneyBR(String(r.value || r.valor || ''))
      };
    });
  }

  async function parseItauPdfWithOcr(pdf, fileName) {
    await ensureTesseract();

    setStatus(els.fileStatus, `${fileName}: PDF em imagem detectado. Iniciando OCR...`);
    let currentPage = 1;
    const logger = m => {
      if (m && m.status === 'recognizing text' && Number.isFinite(m.progress)) {
        const pct = Math.max(0, Math.min(100, Math.round(m.progress * 100)));
        setStatus(els.fileStatus, `${fileName}: OCR página ${currentPage}/${pdf.numPages} — ${pct}%`);
      }
    };

    const worker = await createOcrWorker(logger, fileName);
    setStatus(els.fileStatus, `${fileName}: motor OCR carregado. Preparando leitura...`);

    try {
      if (worker.setParameters) {
        await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
      }

      const rows = [];
      for (let p = 1; p <= pdf.numPages; p++) {
        currentPage = p;
        setStatus(els.fileStatus, `${fileName}: preparando OCR página ${p}/${pdf.numPages}...`);
        const page = await pdf.getPage(p);
        const viewport = page.getViewport({ scale: 3.0 });
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;

        const prepared = preprocessCanvasForOcr(canvas);
        let result = await worker.recognize(prepared);
        let text = result && result.data ? String(result.data.text || '') : '';
        let pageRows = parseOcrItauText(text);

        // Se a página inteira falhar, tenta somente a faixa onde a tabela costuma ficar.
        // Isso remove cabeçalho/rodapé e aumenta bastante a precisão em PDFs “Microsoft Print to PDF”.
        if (!pageRows.length) {
          setStatus(els.fileStatus, `${fileName}: refinando leitura da tabela na página ${p}...`);
          const crop = document.createElement('canvas');
          const cropCtx = crop.getContext('2d', { willReadFrequently: true });
          const top = Math.floor(prepared.height * 0.14);
          const bottom = Math.floor(prepared.height * 0.47);
          crop.width = prepared.width;
          crop.height = Math.max(1, bottom - top);
          cropCtx.fillStyle = '#ffffff'; cropCtx.fillRect(0, 0, crop.width, crop.height);
          cropCtx.drawImage(prepared, 0, top, prepared.width, crop.height, 0, 0, crop.width, crop.height);
          result = await worker.recognize(crop);
          text = result && result.data ? String(result.data.text || '') : '';
          pageRows = parseOcrItauText(text);
          crop.width = crop.height = 1;
        }

        pageRows.forEach(r => rows.push({ ...r, page: p }));
        canvas.width = canvas.height = 1;
        prepared.width = prepared.height = 1;
      }

      const unique = [];
      const seen = new Set();
      for (const r of rows) {
        const key = `${r.payee}|${r.date}|${r.value}|${r.yourNumber}`;
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(r);
      }

      if (!unique.length) {
        throw new Error('O PDF foi aberto, mas o OCR não reconheceu as linhas da tabela. Use o relatório “Boletos baixados e liquidados” sem recortar a página.');
      }

      return unique.map((r, i) => {
        const parsed = C.parseBankTitle(r.yourNumber);
        return {
          id: 'I' + (i + 1),
          sourceRow: `PDF OCR pág. ${r.page}`,
          payee: r.payee,
          yourNumber: r.yourNumber,
          note: parsed.note,
          installment: parsed.installment,
          date: r.date,
          value: C.round2(r.value)
        };
      }).filter(r => r.note);
    } finally {
      try { await worker.terminate(); } catch (_) {}
    }
  }

  async function parseItauPdf(file) {
    await ensurePdfJs();
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const rowPattern = /^(.+?)\s+(\d{2}\/\d{2}\/\d{4})\s+(\d{2}\/\d{2}\/\d{4})\s+([\d.]+,\d{2})\s+(\d{3})\s+(\d+)\s+(\d+)\s+(Liquidado|Baixado)\s+Cobran[cç]a\b/i;
    const unique = new Map();
    let beneficiary = '', cnpj = '', reportFound = false, invalid = 0;
    try {
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const lines = groupPdfItemsIntoLines(content.items);
        for (const line of lines) {
          const t = line.text;
          if (normalizePdfText(t).includes('boletos baixados e liquidados')) reportFound = true;
          const b = t.match(/Nome do benefici[aá]rio\s*:\s*(.+)$/i);
          const n = t.match(/CNPJ\s*:\s*([\d./-]+)/i);
          if (b) beneficiary = b[1].trim();
          if (n) cnpj = n[1];
          const m = t.match(rowPattern);
          if (!m) {
            if (/\b(?:Liquidado|Baixado)\b/i.test(t) && /\d{2}\/\d{2}\/\d{4}/.test(t)) invalid++;
            continue;
          }
          const [, payee, dueDate, date, amount, wallet, ourNumber, yourNumber, status] = m;
          const value = C.parseMoneyBR(amount);
          const parsed = C.parseBankTitle(yourNumber);
          if (!parsed.note || !Number.isFinite(value)) { invalid++; continue; }
          const key = [wallet, ourNumber, yourNumber, date, status, amount].join('|');
          if (!unique.has(key)) unique.set(key, {
            sourceRow: 'PDF pág. ' + p, payee, dueDate, date, value: C.round2(value),
            wallet, ourNumber, yourNumber, status, note: parsed.note, installment: parsed.installment
          });
        }
      }
    } finally { await pdf.destroy(); }
    if (!reportFound || !unique.size) throw new Error('Não reconheci o relatório Boletos baixados e liquidados do Itaú. Selecione o PDF original com texto selecionável.');
    if (invalid) throw new Error('Há ' + invalid + ' linha(s) de cobrança que não puderam ser lidas com segurança. Confira o PDF antes de conciliar.');
    const all = Array.from(unique.values());
    const liquidated = all.filter(r => r.status.toLowerCase() === 'liquidado');
    const lowered = all.filter(r => r.status.toLowerCase() === 'baixado');
    if (state.primaryFile !== file) throw new Error('A seleção do PDF foi alterada.');
    state.pdfReport = { beneficiary, cnpj, loweredCount: lowered.length, loweredValue: C.round2(lowered.reduce((s,r) => s+r.value,0)) };
    if (window.CentralShell && window.CentralShell.setReportCompany) window.CentralShell.setReportCompany(beneficiary);
    return all.map((r,i) => ({ ...r, bankStatus: r.status, id: 'I' + (i+1) }));
  }

  async function handleFiles(files) {
    const file = files && files[0];
    if (!file) return;
    state.primaryFile = file;
    state.itauRows = [];
    state.reconciliation = null;
    state.pdfReport = null;
    els.results.classList.add('hidden');
    els.mainMessage.textContent = '';
    if (window.CentralShell && window.CentralShell.setReportCompany) window.CentralShell.setReportCompany('');
    els.analyzeBtn.disabled = true;
    setStatus(els.fileStatus, file.name + ': lendo PDF...');
    try {
      if (!/\.pdf$/i.test(file.name)) throw new Error('Selecione o relatório de cobrança em PDF.');
      const rows = await parseItauPdf(file);
      if (state.primaryFile !== file) return;
      state.itauRows = rows;
      const report = state.pdfReport;
      const total = rows.filter(r => C.normalizeText(r.bankStatus) === 'liquidado').reduce((s, r) => s + r.value, 0);
      const identity = [report.beneficiary, report.cnpj].filter(Boolean).join(' / ');
      setStatus(els.fileStatus, file.name + ': ' + (identity ? identity + ' · ' : '') + (rows.length - report.loweredCount) + ' liquidados (' + brl(total) + '). ' + report.loweredCount + ' baixados (' + brl(report.loweredValue) + ').', 'ok');
    } catch (err) {
      if (state.primaryFile !== file) return;
      state.itauRows = [];
      setStatus(els.fileStatus, err.message || 'Não foi possível ler o PDF.', 'error');
    } finally {
      if (state.primaryFile === file) els.analyzeBtn.disabled = false;
    }
  }

  function analyze() {
    els.mainMessage.textContent = '';
    els.results.classList.add('hidden');
    state.reconciliation = null;
    try {
      if (!state.itauRows.length) throw new Error('Selecione um PDF de cobrança válido do Itaú.');
      const dealerText = els.dealerText.value.trim();
      if (!dealerText) throw new Error('Cole a relação de movimentos do Dealer.');
      const entries = C.parseDealerText(dealerText);
      setStatus(els.dealerStatus, entries.length + ' movimentos reconhecidos no Dealer.', 'ok');
      state.reconciliation = C.reconcile(state.itauRows, entries);
      state.view = 'exceptions';
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === state.view));
      updateSummary(); render(); els.results.classList.remove('hidden');
      els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      els.mainMessage.textContent = err && err.message ? err.message : 'Não foi possível analisar os dados.';
      els.mainMessage.style.color = '#c0392b';
    }
  }

  function resultViews() {
    const all = state.reconciliation.results;
    const onlyDealer = state.reconciliation.dealerOnly || [];
    return {
      all: [...all, ...onlyDealer],
      exceptions: [...all.filter(r => ['difference','missing','review'].includes(r.status)), ...onlyDealer],
      lowered: all.filter(r => r.status === 'bankLowered'),
      adjustments: all.filter(r => r.status !== 'bankLowered' && (r.status === 'adjustment' || r.status === 'review' || r.interest > C.MONEY_TOLERANCE || r.discount > C.MONEY_TOLERANCE))
    };
  }

  function rowValue(r) {
    return r.status === 'dealerOnly' ? (r.dealerAdjusted ?? r.dealerValue) : (r.bankTitleValue ?? r.value);
  }

  function shortStatus(r) {
    switch (r.status) {
      case 'bankLowered': return ['Baixado', 'badge-warn'];
      case 'missing': return ['Não localizado', 'badge-error'];
      case 'difference': return ['Divergência', 'badge-error'];
      case 'dealerOnly': return ['Somente Dealer', 'badge-error'];
      case 'review': return ['Revisar', 'badge-warn'];
      case 'adjustment': return [r.interest > C.MONEY_TOLERANCE && r.discount > C.MONEY_TOLERANCE ? 'Juros / desconto' : r.interest > C.MONEY_TOLERANCE ? 'Com juros' : r.discount > C.MONEY_TOLERANCE ? 'Com desconto' : 'Com ajuste', 'badge-warn'];
      default: return ['Conciliado', 'badge-ok'];
    }
  }

  function updateSummary() {
    const rr = state.reconciliation.results;
    const views = resultViews();
    const total = rr.reduce((s,r) => s + (r.value || 0), 0);
    const ok = rr.filter(r => ['ok','adjustment','grouped'].includes(r.status)).length;
    const missing = rr.filter(r => r.status === 'missing').length;
    const withInterest = views.adjustments.filter(r => r.interest > C.MONEY_TOLERANCE).length;
    const withDiscount = views.adjustments.filter(r => r.discount > C.MONEY_TOLERANCE).length;
    const otherAdjustments = views.adjustments.filter(r => !(r.interest > C.MONEY_TOLERANCE) && !(r.discount > C.MONEY_TOLERANCE)).length;
    const divergentValue = views.exceptions.reduce((s,r) => s + Math.abs(r.finalDifference ?? r.difference ?? 0), 0);
    $('kpiItau').textContent = rr.length;
    $('kpiItauTotal').textContent = brl(total);
    $('kpiOk').textContent = ok;
    $('kpiOkSub').textContent = ok + (ok === 1 ? ' título conciliado' : ' títulos conciliados') + (rr.length - views.lowered.length !== ok ? ' de ' + (rr.length - views.lowered.length) : '');
    $('kpiLowered').textContent = views.lowered.length;
    $('kpiLoweredSub').textContent = views.lowered.length + (views.lowered.length === 1 ? ' título baixado' : ' títulos baixados');
    $('kpiLoweredTotal').textContent = brl(views.lowered.reduce((s,r) => s + (r.bankTitleValue || 0), 0));
    $('kpiDiff').textContent = views.exceptions.length;
    $('kpiDiffValue').textContent = brl(C.round2(divergentValue));
    $('kpiDiffValue').classList.toggle('amount-alert', views.exceptions.length > 0);
    $('kpiDiffValue').classList.toggle('amount-ok', views.exceptions.length === 0);
    $('kpiMissing').textContent = missing;
    $('kpiAdjust').textContent = views.adjustments.length;
    const adjustments = [];
    if (withInterest) adjustments.push(withInterest + ' com juros');
    if (withDiscount) adjustments.push(withDiscount + ' com desconto');
    if (otherAdjustments) adjustments.push(otherAdjustments + ' para revisão/ajuste');
    $('kpiAdjustSub').textContent = (views.exceptions.length ? views.exceptions.length + ' pendência(s)' + (adjustments.length ? ' · ' : '') : '') + (adjustments.join(' · ') || (views.exceptions.length ? '' : 'Sem ajustes'));
    document.querySelectorAll('.tab[data-view]').forEach(t => {
      const labels = {exceptions:'Divergências',lowered:'Baixados',adjustments:'Ajustes',all:'Todos'};
      t.textContent = labels[t.dataset.view] + ' (' + views[t.dataset.view].length + ')';
    });
  }

  function currentRows() {
    if (!state.reconciliation) return [];
    const views = resultViews();
    let rows = views[state.view] || views.exceptions;
    const q = C.normalizeText(state.search);
    if (q) rows = rows.filter(r => C.normalizeText([r.payee,r.note,r.installment,r.yourNumber,r.bankStatus,r.reason,shortStatus(r)[0]].join(' ')).includes(q));
    return rows;
  }

  function detailHtml(r) {
    const fields = [
      ['Status Itaú', r.bankStatus || (r.status === 'dealerOnly' ? 'Sem registro no Itaú' : '')],
      ['Seu número', r.yourNumber], ['Nosso número', r.ourNumber],
      ['Vencimento', r.dueDate], ['Data Itaú', r.status === 'dealerOnly' ? '' : r.date],
      ['Valor nominal', Number.isFinite(r.bankTitleValue) ? brl(r.bankTitleValue) : ''],
      ['Recebido Itaú', brl(r.value)], ['Principal Dealer', brl(r.dealerPrincipal)],
      ['Juros', brl(r.interest)], ['Desconto', brl(r.discount)],
      ['Total após ajustes', brl(r.dealerAdjusted)],
      ['Diferença', brl(r.difference)], ['Diferença após ajustes', brl(r.finalDifference)],
      ['Data caixa Dealer', r.dealerDate || (r.status === 'dealerOnly' ? r.date : '')],
      ['Data movimento Dealer', r.dealerMovementDate], ['Lançamento Dealer', r.launch]
    ].filter(([,v]) => v !== '' && v !== null && v !== undefined);
    return '<div class="result-details"><div class="result-detail-reason">' + esc(r.reason || '') + '</div><dl>' + fields.map(([label,v]) => '<div><dt>' + esc(label) + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl></div>';
  }

  function render() {
    const rows = currentRows();
    els.resultBody.innerHTML = rows.map((r,i) => {
      const [label,cls] = shortStatus(r);
      const parcel = r.installment ? 'Parcela ' + esc(r.installment) : '';
      const id = 'cobranca-detail-' + i;
      return '<tr class="result-main"><td class="payee">' + esc(r.payee || '—') + '</td>' +
        '<td class="title-cell"><button type="button" class="title-toggle" aria-expanded="false" aria-controls="' + id + '"><strong>' + esc(r.note || r.yourNumber || '—') + '</strong><span class="title-chevron" aria-hidden="true">▾</span></button>' +
        (parcel ? '<small>' + parcel + '</small>' : '') + '</td>' +
        '<td class="money result-value"><strong>' + brl(rowValue(r)) + '</strong></td>' +
        '<td><span class="badge ' + cls + '">' + esc(label) + '</span></td></tr>' +
        '<tr class="result-detail-row hidden" id="' + id + '"><td colspan="4">' + detailHtml(r) + '</td></tr>';
    }).join('');
    const emptyDivergence = state.view === 'exceptions' && !state.search && !rows.length;
    els.emptyState.textContent = emptyDivergence ? 'Nenhuma divergência encontrada. Todos os recebimentos foram conciliados.' : 'Nenhum registro nesta visão.';
    els.emptyState.classList.toggle('empty-ok', emptyDivergence);
    els.emptyState.classList.toggle('hidden', rows.length > 0);
    els.rowCount.textContent = rows.length + (rows.length === 1 ? ' registro' : ' registros');
  }

  els.resultBody.addEventListener('click', e => {
    const button = e.target.closest('.title-toggle');
    if (!button) return;
    const detail = $(button.getAttribute('aria-controls'));
    if (!detail) return;
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    detail.classList.toggle('hidden', !open);
  });

  function exportExcel() {
    if (!state.reconciliation || !window.XLSX) return;
    const rows = state.reconciliation.results.map(r => ({
      'Pagador': r.payee,
      'CPF/CNPJ Itaú': r.cnpj || '',
      'Títulos vinculados e credores Dealer': (r.matchedTitles||[]).map(d=>`${d.note||d.parcel||d.id} - ${d.name||''} - ${brl(d.value)}`).join(' + '),
      'Título Dealer': r.note,
      'Parcela': r.installment,
      'Seu número Itaú': r.yourNumber,
      'Data Itaú': r.date,
      'Status Itaú': r.bankStatus || '',
      'Valor nominal do título Itaú': r.bankTitleValue ?? r.value,
      'Valor total recebido no Itaú': r.value,
      'Valor principal Dealer': r.dealerPrincipal,
      'Juros': r.interest,
      'Desconto': r.discount,
      'Valor total recebido pelo título (Dealer)': r.dealerAdjusted,
      'Ajuste líquido (juros - desconto)': r.adjustmentValue,
      'Recebimento Dealer': r.receipt,
      'Valor Dealer (recebimento)': r.dealerValue,
      'Valor Dealer ajustado': r.dealerAdjusted,
      'Diferença Itaú x total recebido': r.difference,
      'Saldo final após ajustes': r.finalDifference,
      'Situação': r.reason,
      'Lançamento Dealer': r.launch || '',
      'Data Dealer (Dt. Caixa)': r.dealerDate || '',
      'Data Dealer (Dt. Movimento)': r.dealerMovementDate || '',
      'Relação de datas': r.dateRelation || ''
    }));
    const exceptions = rows.filter((_, i) => ['difference','missing','review'].includes(state.reconciliation.results[i].status));
    const dealerOnly = state.reconciliation.dealerOnly.map(r => ({
      'Título Dealer': r.note, 'Data Dealer (Dt. Caixa)': r.date, 'Data Dealer (Dt. Movimento)': r.dealerMovementDate || '', 'Recebimento Dealer': r.receipt,
      'Juros': r.interest, 'Desconto': r.discount, 'Valor Dealer (recebimento)': r.dealerValue, 'Valor Dealer ajustado': r.dealerAdjusted,
      'Diferença Itaú x total recebido': r.difference, 'Saldo final após ajustes': r.finalDifference,
      'Situação': r.reason, 'Lançamento Dealer': r.launch || ''
    }));

    const wb = XLSX.utils.book_new();
    const allExceptions = [...exceptions, ...dealerOnly];
    const ws1 = XLSX.utils.json_to_sheet(allExceptions.length ? allExceptions : [{ 'Situação': 'Sem divergências' }]);
    const ws2 = XLSX.utils.json_to_sheet(rows);
    const ws3 = XLSX.utils.json_to_sheet(dealerOnly.length ? dealerOnly : [{ 'Situação': 'Nenhum movimento somente no Dealer' }]);
    ws1['!cols'] = [{wch:34},{wch:15},{wch:9},{wch:17},{wch:12},{wch:15},{wch:18},{wch:12},{wch:12},{wch:16},{wch:15},{wch:34},{wch:19},{wch:14}];
    ws2['!cols'] = ws1['!cols'];
    XLSX.utils.book_append_sheet(wb, ws1, 'Divergências');
    XLSX.utils.book_append_sheet(wb, ws2, 'Conciliação Completa');
    XLSX.utils.book_append_sheet(wb, ws3, 'Somente Dealer');
    XLSX.writeFile(wb, `conciliacao_itau_dealer_${new Date().toISOString().slice(0,10)}.xlsx`);
  }

  async function copyTable() {
    const rows = currentRows();
    const header = ['PAGADOR','TÍTULO','PARCELA','VALOR','STATUS'];
    const body = rows.map(r => [r.payee || '', r.note || '', r.installment || '', Number.isFinite(rowValue(r)) ? rowValue(r).toFixed(2).replace('.', ',') : '', shortStatus(r)[0]].join('\t'));
    try {
      await navigator.clipboard.writeText([header.join('\t'), ...body].join('\n'));
      const old = els.copyBtn.textContent;
      els.copyBtn.textContent = 'Copiado';
      setTimeout(() => els.copyBtn.textContent = old, 1200);
    } catch {
      alert('Não foi possível copiar automaticamente.');
    }
  }

  function clearAll() {
    state.itauRows = []; state.reconciliation = null; state.view = 'exceptions'; state.search = ''; state.primaryFile = null; state.pdfReport = null;
    if (window.CentralShell && window.CentralShell.setReportCompany) window.CentralShell.setReportCompany('');
    els.itauFile.value = '';
    els.dealerText.value = ''; els.searchInput.value = ''; els.mainMessage.textContent = '';
    els.results.classList.add('hidden');
    els.analyzeBtn.disabled = false;
    setStatus(els.fileStatus, '');
    setStatus(els.dealerStatus, '');
  }

  els.itauFile.addEventListener('change', e => handleFiles(e.target.files));
  els.dealerText.addEventListener('input', () => {
    state.reconciliation = null;
    els.results.classList.add('hidden');
    els.mainMessage.textContent = '';
    const text = els.dealerText.value.trim();
    if (!text) return setStatus(els.dealerStatus, '');
    try { const rows = C.parseDealerText(text); setStatus(els.dealerStatus, rows.length + ' movimentos reconhecidos.', 'ok'); }
    catch { setStatus(els.dealerStatus, 'Texto inserido. A análise validará a estrutura.', 'muted'); }
  });
  els.analyzeBtn.addEventListener('click', analyze);
  els.clearBtn.addEventListener('click', clearAll);
  els.exportBtn.addEventListener('click', exportExcel);
  els.copyBtn.addEventListener('click', copyTable);
  els.searchInput.addEventListener('input', e => { state.search = e.target.value; render(); });
  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    state.view = tab.dataset.view;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
    render();
  }));

  // V48.4: arrastar e soltar passou para o shell da Central (shell.js), em todos os campos de arquivo.
})();

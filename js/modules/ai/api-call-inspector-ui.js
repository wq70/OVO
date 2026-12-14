(() => {
  'use strict';
  const app = window.ApiCallInspector;
  const $ = id => document.getElementById('ac-' + id);
  const root = document.getElementById('api-call-inspector-screen');
  if (!app || !root) return;
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  const btn = (label, action, cls) => {
    const node = el('button',label,cls);
    node.type = 'button';
    node.onclick = action;
    return node;
  };
  // 线条图标统一使用 24 格画布，跟随浅色和夜间主题。
  const paths = {
    back: 'M15 5l-7 7 7 7',
    check: 'M5 12l5 5L19 7',
    select: 'M3 6l2 2 4-5M13 6h8M3 17l2 2 4-5M13 17h8',
    export: 'M12 15V3m-4 4 4-4 4 4M5 11H4v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8h-1',
    pulse: 'M2 12h5l3-9 4 18 3-9h5',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
    filter: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
    settings: 'M9.5 3 10 2h4l.6 2.4 2.2 1.3 2.4-.7 2 3.5-1.7 1.9v3.1l1.7 2-2 3.5-2.4-.7-2.2 1.3L14 22h-4l-.6-2.4-2.2-1.3-2.4.7-2-3.5 1.7-2v-3.1L2.8 8.5l2-3.5 2.4.7 2.2-1.3L9.5 3ZM15.3 12a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 1 1 6.6 0',
    close: 'M6 6l12 12M18 6 6 18',
    next: 'M9 5l7 7-7 7',
    compare: 'M8 3 4 7l4 4M4 7h16M16 13l4 4-4 4M20 17H4',
    chat: 'M21 12a9 8.5 0 0 1-13 7.6L3 21l1.4-4.5A9 8.5 0 1 1 21 12ZM8 10h8m-8 4h5',
    file: 'M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h4',
    picture: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 16l5-5 4 4 3-3 6 6M16 8h.01',
    video: 'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm11 5 5-3v10l-5-3',
    audio: 'M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4',
    memory: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
    code: 'm8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16',
    retry: 'M4 10a8.5 8.5 0 1 1 1 7M4 4v6h6',
    duplicate: 'M9 8h10q2 0 2 2v9q0 2-2 2H9q-2 0-2-2v-9q0-2 2-2ZM15 4V3H5a2 2 0 0 0-2 2v10h1M14 12v3m0 2.5v.1',
    failed: 'M12 8v5m0 3v.1M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0'
  };
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('class','ac-icon');
    const p = document.createElementNS(svg.namespaceURI,'path');
    p.setAttribute('d',paths[name]);
    svg.append(p);
    return svg;
  }
  for (const node of root.querySelectorAll('[data-ac-icon]')) node.prepend(icon(node.dataset.acIcon));
  function rowIcon(r) {
    if (r.duplicate) return 'duplicate';
    if (bad(r)) return 'failed';
    if (r.retry) return 'retry';
    if (r.query) return 'search';
    for (const [pattern,name] of [[/记忆|索引/,'memory'],[/语音|音乐|通话/,'audio'],[/视频/,'video'],
        [/识图|生图|图片|头像/,'picture'],[/聊天|私聊|群聊|论坛|朋友圈|私信/,'chat'],[/设置|接口|工具/,'code']]) {
      if (pattern.test(r.feature)) return name;
    }
    return 'file';
  }
  function duration(ms) {
    if (ms == null) return '—';
    return ms < 1000 ? Math.round(ms)+' 毫秒' : Number((ms/1000).toFixed(2))+' 秒';
  }
  // 以当前筛选范围内的时间戳为准。没有请求时显示零线，不补造波峰。
  let chartTimer;
  function drawChart() {
    clearTimeout(chartTimer);
    if (!root.classList.contains('active') || document.hidden) return;
    const now = Date.now();
    const samples = Array(30).fill(0);
    let count=0, elapsed=0, completed=0;
    for (const r of visible) {
      const age = now - r.timestamp;
      if (age < 0 || age >= 60000) continue;
      samples[29-Math.floor(age/2000)]++;
      count++;
      if (Number.isFinite(r.duration) && !r.interrupted) { elapsed+=r.duration; completed++; }
    }
    $('rpm').textContent=count;
    const [average,unit] = duration(completed ? elapsed/completed : null).split(' ');
    $('duration').replaceChildren(el('strong',average),unit ? ' '+unit : '');
    const peak = Math.max(1,...samples);
    const ys = samples.map(n=>54-n*47/peak);
    const dx = 300/(samples.length-1);
    let line='M0 '+ys[0];
    for (let i=1;i<ys.length;i++) {
      const mid=(i-.5)*dx;
      line+=' C'+mid+' '+ys[i-1]+' '+mid+' '+ys[i]+' '+(i*dx)+' '+ys[i];
    }
    $('wave').setAttribute('d',line);
    $('area').setAttribute('d',line+' V60 H0 Z');
    $('point').style.top=ys.at(-1)/60*100+'%';
    $('plot').setAttribute('aria-label','最近一分钟共 '+count+' 次请求，每两秒最多 '+Math.max(...samples)+' 次');
    if (count) chartTimer=setTimeout(drawChart,1000);
  }
  document.addEventListener('visibilitychange',drawChart);
  const time = r => new Date(r.timestamp).toLocaleTimeString('zh-CN',{hour12:false}) + '.' + String(r.timestamp % 1000).padStart(3,'0');
  const day = r => new Date(r.timestamp).toLocaleDateString('zh-CN');
  const bad = r => !!(r.interrupted || r.error || r.applicationError || r.ok === false);
  const amount = r => r.usage?.total ?? (r.usage?.input != null && r.usage?.output != null ? r.usage.input + r.usage.output : null);
  const state = r => r.duplicate ? '疑似重复' : r.retry ? '重试' : bad(r) ? '异常' : r.duration == null ? '进行中' : r.query ? '查询' : '已返回';
  const unique = list => Array.from(new Set(list.filter(Boolean)));
  const parse = text => { try { return JSON.parse(text); } catch { return null; } };
  let rows = [], visible = [], kind = 'all', filters = {}, version = 0;
  const stack = [];
  function modal(title) {
    const dlg = el('dialog',null,'ac-dialog');
    dlg.setAttribute('aria-label',title);
    const head = el('div',null,'ac-top');
    const panel = el('div',null,'ac-panel');
    const status = el('div','','ac-status');
    status.setAttribute('role','status');
    const origin = document.activeElement;
    const cleanup = [];
    const id = app.operation();
    function close(fromHistory = false) {
      if (stack.at(-1)?.id !== id) return;
      stack.pop();
      dlg.close();
      cleanup.forEach(fn => fn());
      dlg.remove();
      if (origin?.isConnected) origin.focus({preventScroll:true});
      if (!fromHistory && history.state?.ovoInspect === id) history.back();
      if (!stack.length && dirty) void refresh();
    }
    const x = btn('关闭',()=>close());
    x.setAttribute('aria-label','关闭');
    x.className='ac-round';
    x.replaceChildren(icon('close'));
    head.append(el('h2',title),x);
    dlg.append(head,panel,status);
    dlg.oncancel = event => { event.preventDefault(); close(); };
    dlg.onclick = event => {
      if (event.target !== dlg) return;
      const b = dlg.getBoundingClientRect();
      if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) close();
    };
    document.body.append(dlg);
    stack.push({id,close});
    try { history.pushState({...history.state,ovoInspect:id},''); } catch {}
    dlg.showModal();
    return {panel,close,cleanup,say:text=>status.textContent=text};
  }
  window.addEventListener('popstate', e=>{
    const current = stack.at(-1);
    if (current && current.id !== e.state?.ovoInspect) current.close(true);
  });
  function confirmAction(title, warning, action, run) {
    const d = modal(title);
    d.panel.classList.add('ac-confirm');
    d.panel.append(el('p',warning),btn('取消',()=>d.close()),btn(action,async event=>{
      event.currentTarget.disabled = true;
      try { await run(); d.close(); }
      catch { d.say('操作未完成，请检查本机存储空间。'); d.panel.lastChild.disabled = false; }
    },'ac-primary'));
  }
  function field(d, label, type, value, choices) {
    const wrap = el('label',label);
    const input = el(choices ? 'select':'input');
    if (choices) for (const [id,name] of choices) input.add(new Option(name,id));
    else input.type = type;
    if (type === 'checkbox') { input.checked = !!value; wrap.className = 'ac-switch'; }
    else input.value = value ?? '';
    wrap.append(input);
    d.panel.append(wrap);
    return input;
  }
  $('options').onclick = () => {
    const d = modal('记录设置');
    const on = field(d,'在本机记录调用','checkbox',app.recording);
    const limit = field(d,'保留最近多少条（1–500）','number',app.recordLimit);
    limit.min = 1; limit.max = 500; limit.required = true;
    d.panel.append(el('small','包含私密对话、人设、提示词及附件。达到上限后自动清除最早的记录。暂停记录不会清除已有内容。'));
    async function apply(trim = false) {
      if (!limit.reportValidity()) return;
      try {
        if (!await app.setRecordLimit(Number(limit.value),{trim})) {
          return confirmAction('减少保留数量','超过新上限的旧记录将被删除。','确认减少',()=>apply(true));
        }
        app.setRecording(on.checked);
        d.say('设置已保存');
        if (!trim) d.close();
      } catch { d.say('保存失败，请检查本机存储空间。'); }
    }
    d.panel.append(btn('保存设置',()=>apply(),'ac-primary'),btn('清空调用记录',()=>confirmAction('清空调用记录','将删除本机全部调用记录，聊天内容会保留。此操作无法撤销。','确认清空', async ()=>{
      await app.clearHistory();
      d.say('已清空调用记录');
    }),'ac-danger'));
  };
  $('filter').onclick = () => {
    const d = modal('筛选调用');
    const inputs = {};
    for (const [key,name] of [['feature','具体功能'],['actor','角色或群聊'],['model','模型']]) {
      const items = unique([filters[key],...rows.map(r=>r[key])]);
      inputs[key] = field(d,name,'',filters[key],[['','全部'],...items.map(item=>[item,item])]);
    }
    inputs.from = field(d,'开始时间','datetime-local',filters.from);
    inputs.to = field(d,'结束时间','datetime-local',filters.to);
    d.panel.append(btn('应用筛选',()=>{
      const next = Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value]));
      if (next.to && next.from && next.to < next.from) return d.say('结束时间不能早于开始时间');
      filters = next; d.close(); render(); $('scroll').scrollTop=0;
    },'ac-primary'));
  };
  // 只记录勾选时的调用编号。列表刷新或换筛选条件后，不能把新记录自动选上。
  const selected = new Set();
  let selecting = false;
  const dock = root.querySelector('.ac-dock');
  const selectMode = btn('多选',()=>setSelecting(true),'ac-select-mode');
  selectMode.prepend(icon('select'));
  $('count').after(selectMode);
  const selectionBar = el('div',null,'ac-glass ac-dock ac-selection');
  selectionBar.hidden = true;
  selectionBar.setAttribute('role','group');
  selectionBar.setAttribute('aria-label','批量导出');
  const cancelSelection = btn('取消多选',()=>setSelecting(false));
  const selectAll = btn('全选',()=>{
    const check = selected.size !== visible.length;
    if (!check) selected.clear();
    else for (const r of visible) selected.add(r.id);
    for (const row of $('list').querySelectorAll('.ac-row')) {
      row.setAttribute('aria-checked',check);
    }
    updateSelection();
  });
  const selectedCount = el('span');
  selectedCount.setAttribute('role','status');
  const exportSelected = btn('导出',exportRecords,'ac-primary');
  exportSelected.prepend(icon('export'));
  selectionBar.append(cancelSelection,selectAll,selectedCount,exportSelected);
  dock.after(selectionBar);

  function setSelecting(active) {
    selecting = active;
    selected.clear();
    dock.hidden = active;
    selectionBar.hidden = !active;
    $('back').setAttribute('aria-label',active ? '退出多选' : '返回桌面');
    render();
    const target = active ? selectAll : selectMode.disabled ? $('back') : selectMode;
    target.focus({preventScroll:true});
  }
  function updateSelection() {
    selectMode.disabled = !visible.length;
    selectMode.hidden = selecting;
    selectAll.disabled = !visible.length;
    selectAll.textContent = selected.size > 0 && selected.size === visible.length ? '取消全选' : '全选';
    selectedCount.textContent = '已选 ' + selected.size + ' 条';
    exportSelected.disabled = !selected.size;
    const label = selecting ? '导出已选记录' : '导出当前全部记录';
    $('export').title = label;
    $('export').setAttribute('aria-label',label);
    $('export').disabled = selecting ? !selected.size : !visible.length;
  }
  function exportRecords() {
    const list = selecting ? visible.filter(r=>selected.has(r.id)) : visible;
    if (!list.length) return;
    confirmAction('导出 ' + list.length + ' 条记录','文件包含完整请求与回复，可能包含私密信息。另附文件只保留名称、类型和大小。','保存到本机',()=>{
      const data = JSON.stringify(list,(key,value)=>value instanceof Blob ? {type:value.type,bytes:value.size} : value,2);
      const url = URL.createObjectURL(new Blob([data],{type:'application/json'}));
      const a = el('a'); a.href = url; a.download = 'OVO-调用记录-' + Date.now() + '.json';
      document.body.append(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    });
  }
  $('export').onclick = exportRecords;


  function normalize(list) {
    const prior = new Map();
    for (const r of [...list].reverse()) {
      r.legacy = !r.op || !!r.legacy;
      r.op ||= r.trace?.operationId || r.id;
      r.actor ||= r.trace?.chat?.name || '';
      r.feature ||= r.trace?.action || '旧记录';
      r.files ||= [];
      delete r.duplicate;
      const attachments = r.files.filter(f=>f.side==='发送');
      if (r.legacy || r.interrupted || r.query || !r.input || attachments.some(f=>!f.hash) || r.retry || /手动重新生成/.test(r.feature) || r.trigger === '手动生成' || r.trigger === '手动续拍') continue;
      const key = JSON.stringify([r.feature,r.actor,r.chatId,r.endpoint,r.model,r.messageId,r.taskId,attachments.map(f=>f.hash)]);
      if (!prior.has(key)) prior.set(key,new Map());
      const bucket = prior.get(key);
      const previous = bucket.get(r.input);
      if (previous && r.timestamp - previous.timestamp <= 15000) {
        r.duplicate = previous.id;
      }
      bucket.set(r.input,r);
    }
    return list;
  }
  const kindMatches = {all:()=>true, duplicate:r=>r.duplicate, retry:r=>r.retry, failed:bad, query:r=>r.query};
  function render() {
    const q = $('search').value.trim().toLowerCase();
    visible = rows.filter(r=>kindMatches[kind](r) &&
      ['feature','actor','model'].every(key=>!filters[key] || filters[key]===r[key]) &&
      (!filters.from || r.timestamp >= Date.parse(filters.from)) && (!filters.to || r.timestamp < Date.parse(filters.to)+60000) &&
      (!q || [r.feature,r.trigger,r.actor,r.model,r.chatId,r.taskId,r.messageId,r.op,r.outgoingId,r.providerId,r.responseId,r.input,r.output,r.endpoint,r.retry,r.error].some(s=>String(s||'').toLowerCase().includes(q))));
    $('live').textContent = app.recording ? '记录中' : '已暂停';
    $('live').classList.toggle('on',app.recording);
    $('warn').textContent = app.storageError ? '本机存储或采集异常，部分记录可能未保存。' : '';
    const filtered = Object.values(filters).some(Boolean);
    const narrowed = !!q || filtered || kind!=='all';
    $('range').textContent = narrowed ? '筛选请求' : '本机请求';
    $('filter').classList.toggle('ac-applied',filtered);
    $('reset').hidden=!narrowed;
    if (selected.size) {
      const available = new Set(visible.map(r=>r.id));
      for (const id of selected) if (!available.has(id)) selected.delete(id);
    }
    updateSelection();
    $('total').textContent=visible.length;
    $('retries').textContent=visible.filter(r=>r.retry).length;
    const duplicates=visible.filter(r=>r.duplicate).length;
    $('duplicates').textContent=duplicates;
    $('duplicates').classList.toggle('ac-danger',duplicates>0);
    drawChart();
    const known = visible.filter(r=>amount(r)!=null);
    const missing = visible.length-known.length;
    $('usage').textContent = known.length ? known.reduce((n,r)=>n+amount(r),0).toLocaleString() + ' 词元' + (missing?' · '+missing+' 条未知':'')
      : visible.length ? '用量未知' : '';
    for (const b of $('tabs').children) b.setAttribute('aria-pressed', b.dataset.kind===kind);
    const groups = new Map();
    for (const r of visible) {
      if (!groups.has(r.op)) groups.set(r.op,[]);
      groups.get(r.op).push(r);
    }
    $('count').textContent = groups.size + ' 组操作';
    const fragment = document.createDocumentFragment();
    const today=day({timestamp:Date.now()});
    for (const group of groups.values()) {
      const section = el('section',null,'ac-group ac-glass');
      const first = group.at(-1);
      const head=el('div',null,'ac-line ac-group-head');
      const date=day(first);
      head.append(el('strong',first.actor || first.feature.split(' › ')[0]),el('span',(today===date?'今天':date)+' · '+group.length+' 次'));
      section.append(head);
      for (const r of group.reverse()) {
        const row = btn('',()=>{
          if (!selecting) return detail(r);
          if (selected.has(r.id)) selected.delete(r.id);
          else selected.add(r.id);
          row.setAttribute('aria-checked',selected.has(r.id));
          updateSelection();
        },'ac-row');
        row.dataset.record=r.id;
        if (selecting) {
          row.setAttribute('role','checkbox');
          row.setAttribute('aria-checked',selected.has(r.id));
        }
        row.dataset.tone = r.duplicate ? 'duplicate' : bad(r) ? 'failed' : r.retry ? 'retry' : r.query ? 'query' : r.duration==null?'waiting':'normal';
        const badge=el('span',null,'ac-badge');
        badge.append(icon(selecting ? 'check' : rowIcon(r)));
        const copy = el('div',null,'ac-row-copy');
        const line = el('div',null,'ac-line');
        const parts = r.feature.split(' › ');
        const action = parts.pop();
        const path=parts.join(' › ');
        const location = [r.actor!==first.actor?r.actor:'',path===head.firstChild.textContent?'':path].filter(Boolean).join(' · ');
        const title=el('b',null,'ac-action');
        if (location) title.append(el('span',location+' › '));
        title.append(action);
        line.append(title,el('span',state(r),'ac-state'+(r.duplicate || bad(r) ? ' ac-danger':'')));
        const sub=el('div',null,'ac-line ac-sub');
        if (r.model) sub.append(el('span',r.model,'ac-model'));
        sub.append(el('span',amount(r)!=null ? amount(r).toLocaleString()+' 词元' : '用量未知'),el('time',time(r)));
        copy.append(line,sub);
        if (r.retry) copy.append(el('div',r.retry,'ac-reason'));
        row.append(badge,copy);
        section.append(row);
      }
      fragment.append(section);
    }
    if (!visible.length) {
      const empty = el('div',null,'ac-empty');
      const art = el('div',null,'ac-art');
      art.append(icon(narrowed ? 'search' : 'pulse'));
      empty.append(art,el('b',narrowed ? '没有符合条件的记录' : app.recording ? '还没有调用记录' : '已暂停记录'),
        el('p',narrowed ? '试试其他关键词，或重置筛选。' : app.recording ? '聊天、识图或总结后，可以在这里逐笔查看。' : '可在下方设置中重新开启。','ac-note'));
      fragment.append(empty);
    }
    const focusId=document.activeElement?.dataset.record;
    $('list').replaceChildren(fragment);
    if(focusId) Array.from($('list').querySelectorAll('.ac-row')).find(b=>b.dataset.record===focusId)?.focus({preventScroll:true});
  }
  function block(d, title, text, open=false) {
    if (text == null || text === '') return;
    const box = el('details');
    box.append(el('summary',title));
    const raw = typeof text === 'string' ? text : JSON.stringify(text,null,2);
    function fill() {
      if (!box.open || box.children.length>1) return;
      const pre = el('pre');
      const q = $('search').value.trim();
      if (q && raw.includes(q)) {
        let pos=0, at, count=0;
        while (count++ < 500 && (at=raw.indexOf(q,pos))>=0) {
          pre.append(raw.slice(pos,at),el('mark',q));
          pos=at+q.length;
        }
        pre.append(raw.slice(pos));
      } else pre.textContent = raw;
      box.append(pre,btn('复制这一段',async ()=>{
        try { await navigator.clipboard.writeText(raw); d.say('已复制'); }
        catch {
          const range = document.createRange(); range.selectNodeContents(pre);
          const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
          d.say('已选中原文，请长按复制。');
        }
      },'ac-copy'));
    }
    box.ontoggle=fill;
    box.open=open; fill();
    d.panel.append(box);
  }

  // 从相同前后文定位差异。短段逐字求公共子序列，长段沿相同片段分割，避免大文本占满内存。
  function difference(a,b) {
    const left=el('pre'), right=el('pre');
    function same(text) { if(text){left.append(text);right.append(text);} }
    function changed(x,y) {
      if (x) left.append(el('mark',x,'ac-remove'));
      if (y) right.append(el('mark',y,'ac-add'));
    }
    function compare(x,y,depth) {
      let p=0, s=0;
      while(p<x.length && x[p]===y[p]) p++;
      while(s<Math.min(x.length,y.length)-p && x[x.length-1-s]===y[y.length-1-s]) s++;
      same(x.slice(0,p).join(''));
      const suffix=x.slice(x.length-s).join('');
      x=x.slice(p,x.length-s); y=y.slice(p,y.length-s);
      const n=x.length,m=y.length;
      if (!m || !n) changed(x.join(''),y.join(''));
      else if (n*m<=250000) {
        const table = new Uint32Array((n+1)*(m+1));
        const at=(i,j)=>i*(m+1)+j;
        for(let i=n-1;i>=0;i--) for(let j=m-1;j>=0;j--)
          table[at(i,j)] = x[i]===y[j] ? 1+table[at(i+1,j+1)] : Math.max(table[at(i+1,j)],table[at(i,j+1)]);
        let i=0,j=0;
        while(i<n || j<m) {
          const u=i,v=j;
          while(i<n && j<m && x[i]===y[j]) {i++;j++;}
          if (i>u) {same(x.slice(u,i).join(''));continue;}
          while ((i<n || j<m) && x[i]!==y[j]) {
            if(j===m || (i<n && table[at(i+1,j)]>=table[at(i,j+1)])) i++; else j++;
          }
          changed(x.slice(u,i).join(''),y.slice(v,j).join(''));
        }
      } else {
        let found=false;
        if(depth<14) {
          const haystack = y.join('');
          for (const ratio of [.5,.25,.75,.125,.875]) {
            const i=Math.floor(n*ratio), key=x.slice(i,i+32).join('');
            const index=haystack.indexOf(key);
            if(index<0 || key.length<16) continue;
            const j=Array.from(haystack.slice(0,index)).length;
            compare(x.slice(0,i),y.slice(0,j),depth+1);
            same(key);
            compare(x.slice(i+32),y.slice(j+32),depth+1);
            found=true; break;
          }
        }
        if(!found) changed(x.join(''),y.join(''));
      }
      same(suffix);
    }
    compare(Array.from(a),Array.from(b),0);
    return [left,right];
  }
  function compareDialog(r) {
    const d = modal('逐字对比');
    const candidates = rows.filter(item=>item.id!==r.id);
    const match = candidates.find(item=>item.id===r.duplicate) || candidates.find(item=>item.feature===r.feature) || candidates[0];
    const pick = field(d,'选择另一笔调用','',match.id,candidates.map(item=>[item.id,day(item)+' '+time(item)+' '+item.feature+' '+(item.actor||'')]));
    const side = field(d,'对比内容','','input',[['input','发送原文'],['output','返回原文']]);
    const result = el('div',null,'ac-info');
    d.panel.append(result);
    function draw() {
      const other = candidates.find(item=>item.id===pick.value);
      const a=other[side.value] || '',b=r[side.value] || '';
      const attachments = row=>row.files.filter(f=>f.side===(side.value==='input'?'发送':'接收'));
      const first = attachments(other), second = attachments(r);
      const note = !first.length && !second.length ? '' : [...first,...second].some(f=>!f.hash) ? '附件未完成校验，无法比较。'
        : first.length===second.length && first.every((f,i)=>f.hash===second[i].hash) ? '附件内容相同。' : '附件内容不同。';
      if(a===b) {result.textContent = (a ? '两笔保存的文字完全相同。' : '两笔都没有可比文字。')+note;return;}
      const [x,y]=difference(a,b);
      result.replaceChildren(note,el('b','所选记录 · 红色为不同部分'),x,el('hr'),el('b','当前记录 · 绿色为不同部分'),y);
    }
    side.onchange=pick.onchange=draw;
    draw();
  }

  function preview(d, src, type, title) {
    const kind = type?.split('/')[0];
    if (!['image','video','audio'].includes(kind)) return;
    const media=el(kind==='image'?'img':kind);
    if (kind!=='image') {media.controls=true;media.preload='metadata';}
    media.src=src; media.setAttribute('aria-label',title);
    d.panel.append(el('small',title),media);
  }
  function mediaIn(d, value, side) {
    if (!value || typeof value!=='object') return;
    for (const [key,item] of Object.entries(value)) {
      if (typeof item==='object') mediaIn(d,item,side);
      else if (typeof item==='string') {
        const type=item.match(/^data:((?:audio|image|video)\/[\w.+-]+);base64,/i)?.[1];
        if (type) preview(d,item,type,side+' · '+type);
        else if (key==='audio' && item.length>96 && /^[0-9a-f]+$/i.test(item)) {
          const bytes = new Uint8Array(item.length/2);
          for(let i=0;i<bytes.length;i++) bytes[i]=parseInt(item.slice(i*2,i*2+2),16);
          const src=URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'}));
          d.cleanup.push(()=>URL.revokeObjectURL(src));
          preview(d,src,'audio/mpeg',side+' · 语音');
        }
        else if (/^(?:data|b64_json|bytesBase64Encoded|image|audio)$/.test(key) && item.length>96 && /^[\w+/=]+$/.test(item)) {
          const mime=value.mimeType || value.mime_type || (key==='audio'?'audio/mpeg':item.startsWith('/9j/')?'image/jpeg':item.startsWith('iVBOR')?'image/png':null);
          if (mime) preview(d,'data:'+mime+';base64,'+item,mime,side+' · '+mime);
        }
      }
    }
  }
  function messages(d, input) {
    const body=parse(input);
    if (!body) return;
    block(d,'系统指令',body.system || body.systemInstruction?.parts?.map(p=>p.text).join('\n') || body.instructions);
    const list = body.messages || body.contents || body.input;
    if (Array.isArray(list)) list.forEach((msg,i)=>{
      const role = ({system:'系统提示词',developer:'开发指令',user:'输入',assistant:'模型回复',model:'模型回复',tool:'工具返回'})[msg?.role] || msg?.role || '内容';
      const label = (i+1)+' · '+role+(msg?.name?' · '+msg.name:'');
      const content = msg?.content ?? msg?.parts ?? msg;
      if (Array.isArray(content)) content.forEach((part,j)=>block(d,label+' · 第 '+(j+1)+' 段',part?.text ?? part));
      else block(d,label,content);
      if(msg?.tool_calls) block(d,'工具名称与参数',msg.tool_calls);
    });
    else block(d,'发送文本',body.prompt ?? body.text ?? body.input ?? body.instances?.[0]?.prompt);
    block(d,'工具定义',body.tools);
    mediaIn(d,body,'发送');
  }
  function decodedOutput(d, text) {
    if (!text) return;
    const full = parse(text);
    const parts = full ? (Array.isArray(full) ? full : [full]) : text.split(/\r?\n/).map(line=>parse(line.replace(/^data:\s*/,''))).filter(Boolean);
    let output='', thinking='';
    const tools=[];
    for (const part of parts) {
      const message = part?.choices?.[0]?.delta || part?.choices?.[0]?.message || part?.delta || part;
      if (typeof message?.reasoning_content==='string') thinking += message.reasoning_content;
      if (message?.tool_calls) tools.push(message.tool_calls);
      if (typeof message?.content==='string') output += message.content;
      else if (typeof message?.text==='string') output += message.text;
      else if (part?.type==='response.output_text.delta') output += part.delta;
      const segments = part?.candidates?.[0]?.content?.parts || (Array.isArray(message?.content) ? message.content : []);
      for (const item of segments) {
        if (item?.type==='thinking' || item?.thought) thinking += item.thinking || item.text || '';
        else if (item?.text) output += item.text;
        if (item?.functionCall || item?.type==='tool_use') tools.push(item);
      }
    }
    block(d,'回复文字（按返回顺序拼接）',output);
    block(d,'服务商返回的推理文字',thinking);
    block(d,'服务商要求调用的工具',tools.length ? tools : null);
    mediaIn(d,full,'接收');
  }
  function detail(r) {
    const d = modal('调用详情');
    const u = r.usage || {};
    const summary=el('section',null,'ac-info ac-detail');
    const info=el('div',null,'ac-line');
    info.append(el('h3',r.feature),el('span',state(r),'ac-state '+(bad(r)||r.duplicate?'ac-danger':'ac-success')));
    summary.append(info,el('div',day(r)+' · '+time(r)+' · '+(r.interrupted?'结果未知':r.duration==null?'进行中':duration(r.duration)),'ac-note'));
    function item(label,value,where=summary) {
      if(value==null || value==='') return;
      const line=el('div',null,'ac-property');
      line.append(el('span',label),el('span',value));
      where.append(line);
    }
    item('角色或群聊',r.actor);
    item('调用原因',r.trigger);
    item('重试原因',r.retry);
    item('模型',r.model || '未提供');
    item('返回状态',[r.status,bad(r)?'异常':r.ok?'服务已返回':'未收到结果'].filter(Boolean).join(' · '));
    item('异常信息',r.error || r.applicationError);
    d.panel.append(summary);
    if (r.duplicate) {
      const earlier=rows.find(item=>item.id===r.duplicate);
      const callout=el('div',null,'ac-alert');
      callout.append(el('b','15 秒内出现相同请求'),el('p','请用两笔编号核对服务商账单。'));
      if(earlier) item('上一笔',time(earlier)+' · '+(earlier.providerId || earlier.responseId || '无服务商编号'),callout);
      item('这一笔',time(r)+' · '+(r.providerId || r.responseId || '无服务商编号'),callout);
      d.panel.append(callout);
    }
    if (r.interrupted) d.panel.append(el('p','没有保存到完成结果，可能已中断或仍在其他页面处理。请先核对服务商账单。','ac-alert'));
    if (r.legacy) d.panel.append(el('small','旧版记录可能已截断，无法还原缺失的内容。'));
    const usage=el('div',null,'ac-usage-grid');
    for(const [label,value] of [['输入',u.input],['输出',u.output],['缓存',u.cached]]) {
      const cell=el('div');
      cell.append(el('span',label),el('b',value?.toLocaleString() ?? '未知'));
      usage.append(cell);
    }
    d.panel.append(el('h4','用量 · 词元'),usage);
    if(rows.length>1) {
      const compare=btn('逐字对比',()=>compareDialog(r),'ac-primary');
      compare.prepend(icon('compare'));
      d.panel.append(compare);
    }
    d.panel.append(el('h4','请求与回复'));
    block(d,'发送原文',r.input || '（没有请求正文）');
    block(d,'返回原文',r.output || (!r.interrupted && r.duration == null ? '仍在接收，请完成后重新打开。':'（没有返回正文）'));
    const ids=el('details');
    ids.append(el('summary','服务商编号与请求地址'));
    for (const [label,value] of [
      ['发出编号',r.outgoingId],['请求编号',r.providerId || '未返回或网页不可见'],['响应编号',r.responseId],
      ['请求地址',[r.method,r.endpoint].filter(Boolean).join(' ')],['会话编号',r.chatId],['消息编号',r.messageId],
      ['任务编号',r.taskId],['本机操作编号',r.op],['本机请求编号',r.id]
    ]) item(label,value,ids);
    d.panel.append(ids,el('small','凭证已隐藏。查看原文和对比不会重新调用模型。'));
    for(const item of r.files) {
      const url = URL.createObjectURL(item.file);
      d.cleanup.push(()=>URL.revokeObjectURL(url));
      preview(d,url,item.file.type,item.side+' · '+item.name+' · '+item.file.size+' 字节');
    }
    for (const part of r.sources || []) block(d,'原文匹配 · '+part.name,part.content);
    messages(d,r.input);
    decodedOutput(d,r.output);
    block(d,'调用位置',r.source);
  }
  let dirty = false, timer;
  async function refresh() {
    const token = ++version;
    const list = await app.list();
    if (token!==version) return;
    if(stack.length) { dirty=true; return; }
    dirty=false; rows=normalize(list); render();
  }
  app.open=refresh;
  app.events.addEventListener('change',()=>{
    if(!root.classList.contains('active')) return;
    if(stack.length) { dirty=true; return; }
    clearTimeout(timer); timer=setTimeout(refresh,120);
  });
  $('back').onclick=()=>selecting ? setSelecting(false) : switchScreen('home-screen');
  root.addEventListener('keydown',event=>{
    if (event.key==='Escape' && selecting && !event.defaultPrevented && !stack.length) {
      event.preventDefault();
      setSelecting(false);
    }
  });
  function setSearch(open) {
    $('searchbar').hidden=!open;
    $('search-toggle').setAttribute('aria-expanded',open);
    $('records').setAttribute('aria-pressed',!open);
    if (open) $('search').focus();
    else {
      $('search').value='';
      $('search-toggle').focus({preventScroll:true});
      render();
    }
  }
  $('search-toggle').onclick=()=>setSearch($('searchbar').hidden);
  $('search').oninput=()=>{render();$('scroll').scrollTop=0;};
  $('search').onkeydown=e=>{
    if(e.key==='Escape') {e.preventDefault();setSearch(false);}
    if(e.key==='Enter') $('search').blur();
  };
  $('cancel').onclick=()=>setSearch(false);
  $('tabs').onclick=event=>{
    const next=event.target.closest('button')?.dataset.kind;
    if(next) {kind=next;render();$('scroll').scrollTop=0;}
  };
  function reset() {
    filters={}; kind='all';
    setSearch(false);
    $('scroll').scrollTop=0;
    $('records').focus({preventScroll:true});
  }
  $('reset').onclick=reset;
  $('records').onclick=reset;
})();

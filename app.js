'use strict';
const $ = id => document.getElementById(id);
const src = $('source'), preview = $('preview'), sx = src.getContext('2d', {willReadFrequently:true}), px = preview.getContext('2d');
let words = [], drafts = {}, groups = [], busy = false, reviewIndex = 0;
const KEY = 'huaciben-local-v1';
let book = [];
try { const saved = JSON.parse(localStorage.getItem(KEY) || '[]'); if (Array.isArray(saved)) book = saved; } catch(e) { $('status').textContent = '词库读取失败，请检查浏览器存储。'; }
function persist() { try { localStorage.setItem(KEY, JSON.stringify(book)); showCount(); return true; } catch(e) { alert('保存失败：浏览器存储不可用或空间不足。'); return false; } }

function showCount() {
  $('count').textContent = '已收录 ' + book.filter(entry => !entry.archived).length + ' 条';
}

const marks = [];
const original = document.createElement('canvas');
original.width = original.height = 0;
let activeStroke = null;
let penOn = false;
let part = 0;
let drawingFrame = 0;

function updateTools() {
  $('browse').setAttribute('aria-pressed', String(!penOn));
  $('pen').setAttribute('aria-pressed', String(penOn));
  $('pen').disabled = busy;
  $('undo').disabled = $('clear').disabled = busy || !marks.length;
  $('modeHint').textContent = penOn ? '划过目标词，点「浏览」可滑动' : '可滑动、双指缩放，点「画笔」划词';
  $('markCount').textContent = marks.length + ' 笔';
  preview.classList.toggle('drawing', penOn);
}

function cancelStroke(e) {
  if (!activeStroke || (e && e.pointerId !== activeStroke.id)) return;
  const id = activeStroke.id;
  activeStroke = null;
  if (preview.hasPointerCapture(id)) preview.releasePointerCapture(id);
  requestDraw();
}

function setPen(enabled) {
  if (!enabled) cancelStroke();
  penOn = enabled && !busy && !$('editor').hidden;
  updateTools();
}

$('browse').onclick = () => setPen(false);
$('pen').onclick = () => setPen(!penOn);
$('undo').onclick = () => {
  if (busy || !marks.length) return;
  cancelStroke();
  marks.pop();
  updateMarks();
};
$('clear').onclick = () => {
  if (busy || !marks.length || !confirm('清空所有笔迹？手动选词会保留。')) return;
  cancelStroke();
  marks.length = 0;
  updateMarks();
};
window.addEventListener('blur', () => cancelStroke());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) setPen(false);
});

function markHit(box) {
  return marks.some(path => path.some(p =>
    p.x >= box.x0 - 1 && p.x <= box.x1 + 1 && p.y >= box.y0 - 1 && p.y <= box.y1 + 1));
}

function updateMarks() {
  updateTools();
  if (words.length) {
    for (const word of words) word.selected = word.manual ?? markHit(word.bbox);
    renderResults();
  }
  requestDraw();
}

function canReplaceImage() {
  return !(marks.length || words.length) || confirm('更换图片或分栏会清除当前笔迹和未保存的识别结果，继续吗？');
}

function loadPart(next) {
  setPen(false);
  part = next;
  const half = Math.floor(original.width / 2);
  const x = part === 2 ? half : 0;
  src.width = part === 0 ? original.width : Math.ceil(original.width / 2);
  src.height = original.height;
  sx.drawImage(original, x, 0, src.width, src.height, 0, 0, src.width, src.height);
  marks.length = 0;
  words = [];
  drafts = {};
  groups = [];
  $('results').replaceChildren();
  $('tokens').replaceChildren();
  $('intro').hidden = $('sample').hidden = $('confirmArea').hidden = true;
  $('crop').hidden = $('editor').hidden = $('scan').hidden = false;
  $('pickText').textContent = '换图';
  $('status').textContent = '';
  preview.width = src.width;
  preview.height = src.height;
  for (const b of $('crop').children) b.setAttribute('aria-pressed', String(+b.dataset.part === part));
  setBusy(false);
  draw();
}

for (const b of $('crop').children) {
  b.onclick = () => {
    if (!busy && part !== +b.dataset.part && canReplaceImage()) loadPart(+b.dataset.part);
  };
}

function setBusy(value) {
  busy = value;
  $('sample').disabled = $('file').disabled = busy;
  $('scan').disabled = busy || !original.width;
  for (const b of $('crop').children) b.disabled = busy;
  setPen(false);
}

$('sample').onclick = () => {
  if (busy) return;
  original.width = 1000;
  original.height = 320;
  const ctx = original.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 1000, 320);
  ctx.font = '54px Georgia, serif';
  ctx.fillStyle = '#182923';
  ctx.fillText('The vivid colors shine.', 68, 135);
  ctx.fillText('A gentle breeze stirs the leaves.', 68, 222);
  loadPart(0);
};

$('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || busy || !canReplaceImage()) return;
  setBusy(true);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
    original.width = Math.max(1, Math.round(img.naturalWidth * scale));
    original.height = Math.max(1, Math.round(img.naturalHeight * scale));
    original.getContext('2d').drawImage(img, 0, 0, original.width, original.height);
    loadPart(0);
  } catch (error) {
    $('status').textContent = '无法读取这张图片，请换一张试试。';
    setBusy(false);
  } finally {
    URL.revokeObjectURL(url);
  }
};

function requestDraw() {
  if (!drawingFrame) drawingFrame = requestAnimationFrame(draw);
}

function draw() {
  drawingFrame = 0;
  px.clearRect(0, 0, preview.width, preview.height);
  px.drawImage(src, 0, 0);
  px.save();
  px.fillStyle = 'rgba(26, 171, 104, .21)';
  for (const {selected, bbox} of words) {
    if (selected) px.fillRect(bbox.x0, bbox.y0, bbox.x1 - bbox.x0, bbox.y1 - bbox.y0);
  }
  px.strokeStyle = px.fillStyle = 'rgba(215, 63, 69, .6)';
  px.lineWidth = Math.max(5, src.width / 120);
  px.lineCap = px.lineJoin = 'round';
  for (const path of marks) drawStroke(path);
  if (activeStroke) drawStroke(activeStroke.points);
  px.restore();
}

function drawStroke(path) {
  px.beginPath();
  if (path.length === 1) {
    px.arc(path[0].x, path[0].y, px.lineWidth / 2, 0, 2 * Math.PI);
    px.fill();
    return;
  }
  px.moveTo(path[0].x, path[0].y);
  for (let i = 1; i < path.length; i++) px.lineTo(path[i].x, path[i].y);
  px.stroke();
}

function penPoint(e) {
  const r = preview.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(preview.width, (e.clientX - r.left) * preview.width / r.width)),
    y: Math.max(0, Math.min(preview.height, (e.clientY - r.top) * preview.height / r.height))
  };
}

function addPoint(e) {
  const path = activeStroke.points;
  const p = penPoint(e), q = path[path.length - 1];
  const n = Math.ceil(Math.hypot(p.x - q.x, p.y - q.y) / 2);
  for (let i = 1; i <= n; i++) path.push({x:q.x + (p.x - q.x)*i/n, y:q.y + (p.y - q.y)*i/n});
}

// Browsing must leave the entire gesture (including pointer capture) to the browser.
preview.onpointerdown = e => {
  if (!penOn || busy || !e.isPrimary || e.button !== 0 || activeStroke) return;
  e.preventDefault();
  preview.setPointerCapture(e.pointerId);
  activeStroke = {id:e.pointerId, points:[penPoint(e)]};
  requestDraw();
};
preview.onpointermove = e => {
  if (e.pointerId !== activeStroke?.id) return;
  addPoint(e);
  requestDraw();
};
preview.onpointerup = e => {
  if (e.pointerId !== activeStroke?.id) return;
  addPoint(e);
  marks.push(activeStroke.points);
  activeStroke = null;
  updateMarks();
};
preview.onpointercancel = preview.onlostpointercapture = cancelStroke;

const endsSentence = s => /[.!?][”’"')]*$/.test(s);

function collectWords(blocks) {
  let lineBase = 0;
  for (const block of blocks) {
    for (const paragraph of block.paragraphs || []) {
      const flat = [];
      for (const line of paragraph.lines || []) {
        const lineId = lineBase++;
        for (const w of line.words || []) flat.push({text:w.text, bbox:w.bbox, line:lineId});
      }
      flat.forEach((w, i) => {
        let a = i, b = i;
        while (a > 0 && !endsSentence(flat[a-1].text)) a--;
        while (b < flat.length-1 && !endsSentence(flat[b].text)) b++;
        const sentence = flat.slice(a, b+1).map(v => v.text).join(' ');
        words.push({...w, id:words.length, sentence, selected:markHit(w.bbox)});
      });
    }
  }
}

$('scan').onclick = async () => {
  if (busy || !original.width || words.length) return;
  setBusy(true);
  $('status').textContent = '正在加载英文识别模型…';
  let worker;
  try {
    worker = await Tesseract.createWorker('eng', 1, {
      workerPath:'./node_modules/tesseract.js/dist/worker.min.js',
      corePath:'./node_modules/tesseract.js-core',
      langPath:'./node_modules/@tesseract.js-data/eng/4.0.0_best_int',
      workerBlobURL:false,
      cacheMethod:'none',
      logger: m => {
        if (m.status === 'recognizing text') {
          $('status').textContent = '正在识别英文 ' + Math.round((m.progress || 0) * 100) + '%';
        }
      }
    });
    const result = await worker.recognize(src, {}, {text:true, blocks:true});
    collectWords(result.data.blocks || []);
    if (!words.length) {
      $('status').textContent = '没有识别到文字，请换一张清晰图片。';
      return;
    }
    buildChoices();
    renderResults();
    $('choices').open = !groups.length;
    $('scan').hidden = true;
    $('confirmArea').hidden = false;
    $('status').textContent = '识别到 ' + words.length + ' 个词。绿色底纹表示已选中。';
    requestDraw();
  } catch (error) {
    console.error(error);
    words = [];
    $('status').textContent = '识别失败，笔迹已保留。请检查网络后重试。';
  } finally {
    setBusy(false);
    if (worker) await worker.terminate();
  }
};

function field(parent,label,value,kind,onChange) { const l=document.createElement('label'), f=document.createElement(kind==='textarea'?'textarea':'input'); l.textContent=label; f.value=value||''; f.oninput=()=>onChange(f.value); l.appendChild(f); parent.appendChild(l); return f; }

function buildChoices() {
  const root = $('tokens');
  root.replaceChildren();
  for (const w of words) {
    const button = document.createElement('button');
    button.textContent = w.text;
    button.onclick = () => {
      w.manual = w.selected = !w.selected;
      renderResults();
      requestDraw();
    };
    root.appendChild(button);
  }
}

function renderResults() {
  groups = [];
  for (const w of words) {
    $('tokens').children[w.id].setAttribute('aria-pressed', String(w.selected));
    if (!w.selected) continue;
    const last = groups[groups.length-1], prev = last && last[last.length-1];
    if (prev && prev.line === w.line && prev.id + 1 === w.id) last.push(w);
    else groups.push([w]);
  }
  const root = $('results');
  root.replaceChildren();
  $('selectedCount').textContent = groups.length + ' 条';
  $('save').disabled = !groups.length;
  if (!groups.length) {
    const p = document.createElement('p');
    p.textContent = '还没有选词。可以打开画笔划词，也可以从词列表里点选。';
    root.appendChild(p);
  }
  for (const g of groups) {
    const key = g.map(w => w.id).join('-');
    if (!drafts[key]) {
      const word = g.map(w => w.text).join(' ').replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
      drafts[key] = {word, meaning:'', sentence:g[0].sentence};
    }
    const d = drafts[key], card = document.createElement('div');
    card.className = 'item';
    field(card, '单词或词组', d.word, 'input', v => d.word = v);
    field(card, '释义', d.meaning, 'input', v => d.meaning = v);
    field(card, '原句', d.sentence, 'textarea', v => d.sentence = v);
    root.appendChild(card);
  }
}

function addEntries(entries) { const before=book.slice(); let added=0, skipped=0; for(const e of entries){ const word=e.word.trim(); if(!word || book.some(v=>v.word.toLowerCase()===word.toLowerCase())) { skipped++; continue; } book.push({word,meaning:e.meaning.trim(),sentence:e.sentence.trim(),archived:false}); added++; } if(!persist()){book=before; return null;} return {added,skipped}; }

$('save').onclick = () => {
  const entries = groups.map(g => drafts[g.map(w => w.id).join('-')]);
  const result = addEntries(entries);
  if (result) {
    $('status').textContent = '新增 ' + result.added + ' 条，跳过 ' + result.skipped + ' 条空白或重复项。';
    $('confirmArea').hidden = true;
    $('scan').hidden = false;
    $('tokens').replaceChildren();
    $('results').replaceChildren();
    words = [];
    drafts = {};
    groups = [];
    setPen(false);
    requestDraw();
  }
};

function renderBook() { const root=$('booklist'); root.replaceChildren(); const active=book.filter(v=>!v.archived).length, title=document.createElement('p'); title.textContent='共 '+active+' 条（归档 '+(book.length-active)+' 条）'; root.appendChild(title); book.forEach((entry,i)=>{ const card=document.createElement('div'); card.className='item'; const heading=document.createElement('h3'); heading.textContent=entry.archived?'已归档':'词条'; card.appendChild(heading); const tmp={...entry}; field(card,'单词或词组',tmp.word,'input',v=>tmp.word=v); field(card,'释义',tmp.meaning,'input',v=>tmp.meaning=v); field(card,'原句',tmp.sentence,'textarea',v=>tmp.sentence=v); const row=document.createElement('div'); row.className='row'; const save=document.createElement('button'); save.textContent='保存修改'; save.onclick=()=>{ if(!tmp.word.trim()){alert('单词不能为空');return;} const old=book[i]; book[i]={...tmp,word:tmp.word.trim(),meaning:tmp.meaning.trim(),sentence:tmp.sentence.trim()}; if(!persist())book[i]=old; renderBook(); }; const archive=document.createElement('button'); archive.textContent=entry.archived?'恢复':'归档'; archive.onclick=()=>{ entry.archived=!entry.archived; if(!persist())entry.archived=!entry.archived; renderBook(); }; row.append(save,archive); card.appendChild(row); root.appendChild(card); }); }
$('manualSave').onclick=()=>{ const result=addEntries([{word:$('manualWord').value,meaning:$('manualMeaning').value,sentence:$('manualSentence').value}]); if(result){ alert('新增 '+result.added+' 条，跳过 '+result.skipped+' 条空白或重复项。'); if(result.added){ $('manualWord').value=''; $('manualMeaning').value=''; $('manualSentence').value=''; } renderBook(); } };
$('export').onclick=()=>{ const blob=new Blob([JSON.stringify({version:1,entries:book},null,2)],{type:'application/json'}), url=URL.createObjectURL(blob), a=document.createElement('a'); a.href=url; a.download='huaciben-backup.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); };
const importLabel=document.createElement('label'); importLabel.className='file'; importLabel.textContent='导入备份'; const importFile=document.createElement('input'); importFile.type='file'; importFile.accept='application/json,.json'; importLabel.appendChild(importFile); $('export').parentElement.appendChild(importLabel);
importFile.onchange=async e=>{ const f=e.target.files[0]; if(!f)return; try { if(f.size>10000000)throw new Error('备份文件过大'); const data=JSON.parse(await f.text()); if(data.version!==1 || !Array.isArray(data.entries))throw new Error('格式不正确'); const before=book.slice(); let added=0, skipped=0; for(const v of data.entries){ if(!v || typeof v.word!=='string' || typeof v.meaning!=='string' || typeof v.sentence!=='string' || !v.word.trim() || book.some(x=>x.word.toLowerCase()===v.word.trim().toLowerCase())) {skipped++; continue;} book.push({word:v.word.trim(),meaning:v.meaning,sentence:v.sentence,archived:v.archived===true}); added++; } if(!persist()){book=before; return;} alert('导入新增 '+added+' 条，跳过 '+skipped+' 条无效或重复项。'); renderBook(); } catch(err) { alert('无法导入备份：'+String(err)); } finally {e.target.value='';} };
function current() { const active=book.filter(v=>!v.archived); if(!active.length)return null; reviewIndex=((reviewIndex%active.length)+active.length)%active.length; return active[reviewIndex]; }
function showReview(){ const active=book.filter(v=>!v.archived), item=current(); $('answer').value=''; $('feedback').textContent=''; $('check').disabled=!item; $('next').disabled=!item; $('speak').disabled=!item; if(!item){ $('reviewPrompt').textContent='单词本还是空的，先添加词条。'; return; } const escaped=item.word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'), pattern=new RegExp(escaped,'i'); const masked=item.sentence.replace(pattern,'______'); const clue=$('mode').value==='sentence' && item.sentence && masked!==item.sentence ? masked : (item.meaning || '暂无释义，请听发音或回词库补充。'); $('reviewPrompt').textContent=(reviewIndex+1)+' / '+active.length+'　'+clue; }
$('mode').onchange=showReview; $('next').onclick=()=>{reviewIndex++; showReview();}; $('check').onclick=()=>{ const item=current(); if(!item)return; const norm=s=>s.trim().replace(/\s+/g,' ').toLowerCase(); $('feedback').textContent=norm($('answer').value)===norm(item.word)?'正确！':'再看看：'+item.word; };
$('speak').onclick=()=>{ const item=current(); if(!item || !window.speechSynthesis)return; const voice=speechSynthesis.getVoices().find(v=>v.localService && /^en/i.test(v.lang)); if(!voice){ $('feedback').textContent='没有可用的本地英语语音。'; return; } const u=new SpeechSynthesisUtterance(item.word); u.voice=voice; u.lang=voice.lang; speechSynthesis.cancel(); speechSynthesis.speak(u); };

$('answer').onkeydown = e => {
  if (e.key === 'Enter' && !e.isComposing) $('check').click();
};
const tabs = document.querySelectorAll('[data-tab]');
for (const button of tabs) {
  button.onclick = () => {
    setPen(false);
    for (const tab of tabs) {
      $(tab.dataset.tab).hidden = tab !== button;
      if (tab === button) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    if (button.dataset.tab === 'bookPane') renderBook();
    if (button.dataset.tab === 'reviewPane') showReview();
  };
}
showCount();
renderBook();
showReview();

/* ── RecipeVault – app.js ─────────────────────────────────────────────────── */

// ── State ─────────────────────────────────────────────────────────────────────
const state = {
  recipes: [], allTags: [], allCuisines: [],
  currentRecipe: null,
  unitSystem: localStorage.getItem('unitSystem') || 'us',
  portions: 1, basePotions: 1,
  sortCol: 'title', sortDir: 1,
  searchQuery: '',
  activeTags: new Set(), activeCategory: '', activeCuisine: '',
  editingId: null,
  pendingUploadId: null,
};

// ── Unit Conversion ───────────────────────────────────────────────────────────
const US_TO_METRIC = {
  'cup':  { factor: 236.588, unit: 'ml', threshold: 1000, bigUnit: 'l', bigFactor: 0.001 },
  'cups': { factor: 236.588, unit: 'ml', threshold: 1000, bigUnit: 'l', bigFactor: 0.001 },
  'fl oz':{ factor: 29.5735, unit: 'ml' }, 'fl_oz':{ factor: 29.5735, unit: 'ml' },
  'tbsp': { factor: 14.7868, unit: 'ml' }, 'tsp':  { factor: 4.92892, unit: 'ml' },
  'oz':   { factor: 28.3495, unit: 'g', threshold: 1000, bigUnit: 'kg', bigFactor: 0.001 },
  'lb':   { factor: 453.592, unit: 'g', threshold: 1000, bigUnit: 'kg', bigFactor: 0.001 },
  'lbs':  { factor: 453.592, unit: 'g', threshold: 1000, bigUnit: 'kg', bigFactor: 0.001 },
};
function convertQty(qty, unit, toMetric) {
  if (!qty) return { qty, unit };
  const u = (unit || '').toLowerCase().trim();
  if (toMetric) {
    const conv = US_TO_METRIC[u];
    if (!conv) return { qty, unit };
    let newQty = qty * conv.factor, newUnit = conv.unit;
    if (conv.threshold && newQty >= conv.threshold) { newQty *= conv.bigFactor; newUnit = conv.bigUnit; }
    return { qty: newQty, unit: newUnit };
  } else {
    for (const [usUnit, conv] of Object.entries(US_TO_METRIC)) {
      if (conv.unit === u || (conv.bigUnit && conv.bigUnit === u)) {
        const factor = (conv.bigUnit && conv.bigUnit === u) ? conv.factor * conv.bigFactor : conv.factor;
        return { qty: qty / factor, unit: usUnit };
      }
    }
    return { qty, unit };
  }
}
function convertTemperature(text, toMetric) {
  if (toMetric) return text.replace(/(\d+(?:\.\d+)?)\s*°?\s*F\b/g, (_, f) => `${Math.round((parseFloat(f)-32)*5/9)}°C`);
  return text.replace(/(\d+(?:\.\d+)?)\s*°?\s*C\b/g, (_, c) => `${Math.round(parseFloat(c)*9/5+32)}°F`);
}
function formatQty(n) {
  if (!n && n !== 0) return '';
  const fracs = [[0.125,'⅛'],[0.25,'¼'],[0.333,'⅓'],[0.5,'½'],[0.667,'⅔'],[0.75,'¾']];
  const whole = Math.floor(n), frac = n - whole;
  for (const [val, sym] of fracs) if (Math.abs(frac - val) < 0.04) return whole ? `${whole} ${sym}` : sym;
  if (n < 10) return parseFloat(n.toFixed(2)).toString();
  if (n < 100) return parseFloat(n.toFixed(1)).toString();
  return Math.round(n).toString();
}

// ── API ───────────────────────────────────────────────────────────────────────
async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {},
    ...opts,
  });
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || `HTTP ${res.status}`); }
  return res.json();
}

// ── Colors ────────────────────────────────────────────────────────────────────
const CAT_COLORS = {
  'breakfast':'chip-orange','lunch':'chip-teal','dinner':'chip-blue',
  'dessert':'chip-pink','vegan':'chip-green','vegetarian':'chip-green',
  'snack':'chip-purple','soup':'chip-blue','salad':'chip-teal','appetizer':'chip-purple',
};
function catColor(cat) { return cat ? (CAT_COLORS[cat.toLowerCase()] || 'chip-gray') : 'chip-gray'; }
const TAG_PALETTE = ['chip-blue','chip-teal','chip-green','chip-orange','chip-purple','chip-pink','chip-gray'];
const tagColorCache = {};
function tagColor(tag) {
  if (!tagColorCache[tag]) {
    let h = 0; for (let i = 0; i < tag.length; i++) h = (h*31 + tag.charCodeAt(i)) & 0xffffffff;
    tagColorCache[tag] = TAG_PALETTE[Math.abs(h) % TAG_PALETTE.length];
  }
  return tagColorCache[tag];
}

// ── Load ──────────────────────────────────────────────────────────────────────
async function loadAll() { await Promise.all([loadRecipes(), loadTags(), loadCuisines()]); }

async function loadRecipes() {
  try {
    const params = new URLSearchParams();
    if (state.searchQuery) params.set('q', state.searchQuery);
    if (state.activeCategory) params.set('category', state.activeCategory);
    if (state.activeCuisine) params.set('cuisine', state.activeCuisine);
    state.activeTags.forEach(t => params.append('tag', t));
    state.recipes = await api(`/api/recipes?${params}`);
    renderGrid();
  } catch (e) { toast('Failed to load recipes', 'error'); }
}
async function loadTags() { try { state.allTags = await api('/api/tags'); renderFilterSidebar(); } catch(e){} }
async function loadCuisines() { try { state.allCuisines = await api('/api/cuisines'); renderFilterSidebar(); } catch(e){} }

// ── Filter Sidebar ────────────────────────────────────────────────────────────
function renderFilterSidebar() {
  const container = document.getElementById('tagFilterList');
  if (!container) return;
  const cats = [...new Set(state.recipes.map(r => r.category).filter(Boolean))].sort();
  const cuisines = state.allCuisines.filter(c => c.count > 0);
  const tags = state.allTags.filter(t => t.count > 0);
  const hasActive = state.activeTags.size > 0 || state.activeCategory || state.activeCuisine;
  container.innerHTML = `
    ${cats.length ? `<div class="filter-group-label">Category</div>
      ${cats.map(c => `<button class="filter-chip ${state.activeCategory===c?'active':''}" onclick="toggleCategory('${escAttr(c)}')">
        <span class="chip ${catColor(c)}" style="padding:1px 6px;font-size:11px">${escHtml(c)}</span>
      </button>`).join('')}` : ''}
    ${cuisines.length ? `<div class="filter-group-label" style="margin-top:14px">Cuisine</div>
      ${cuisines.map(c => `<button class="filter-chip ${state.activeCuisine===c.name?'active':''}" onclick="toggleCuisine('${escAttr(c.name)}')">
        <span>${escHtml(c.name)}</span><span class="filter-chip-count">${c.count}</span>
      </button>`).join('')}` : ''}
    ${tags.length ? `<div class="filter-group-label" style="margin-top:14px">Tags</div>
      ${tags.map(t => `<button class="filter-chip ${state.activeTags.has(t.name)?'active':''}" onclick="toggleTag('${escAttr(t.name)}')">
        <span>${escHtml(t.name)}</span><span class="filter-chip-count">${t.count}</span>
      </button>`).join('')}` : ''}
    ${hasActive ? `<button class="filter-clear" onclick="clearFilters()">✕ Clear filters</button>` : ''}
  `;
}
function toggleTag(tag) { if(state.activeTags.has(tag)) state.activeTags.delete(tag); else state.activeTags.add(tag); loadRecipes().then(()=>renderFilterSidebar()); }
function toggleCategory(cat) { state.activeCategory = state.activeCategory===cat ? '' : cat; loadRecipes().then(()=>renderFilterSidebar()); }
function toggleCuisine(c) { state.activeCuisine = state.activeCuisine===c ? '' : c; loadRecipes().then(()=>renderFilterSidebar()); }
function clearFilters() { state.activeTags.clear(); state.activeCategory=''; state.activeCuisine=''; loadRecipes().then(()=>renderFilterSidebar()); }

// ── Grid ──────────────────────────────────────────────────────────────────────
function renderGrid() {
  const tbody = document.getElementById('recipeBody');
  const countEl = document.getElementById('recipeCount');
  const emptyEl = document.getElementById('emptyState');
  const q = state.searchQuery.toLowerCase();
  let data = [...state.recipes];
  data.sort((a, b) => {
    let av = a[state.sortCol]??'', bv = b[state.sortCol]??'';
    if (typeof av==='string') av=av.toLowerCase();
    if (typeof bv==='string') bv=bv.toLowerCase();
    return av<bv ? -state.sortDir : av>bv ? state.sortDir : 0;
  });
  countEl.textContent = `${data.length} recipe${data.length!==1?'s':''}`;
  emptyEl.style.display = data.length===0 ? 'flex' : 'none';
  document.querySelector('.grid-wrap table').style.display = data.length===0 ? 'none' : '';
  tbody.innerHTML = data.map(r => {
    const nameHtml = q ? highlight(r.title, q) : escHtml(r.title);
    const tagsHtml = (r.tags||[]).slice(0,3).map(t=>`<span class="chip ${tagColor(t)}" style="font-size:10.5px;padding:1px 6px">${escHtml(t)}</span>`).join('');
    return `<tr data-id="${r.id}" onclick="openRecipe(${r.id})">
      <td class="cell-name">${nameHtml}</td>
      <td><span class="chip ${catColor(r.category)}">${escHtml(r.category||'Uncategorized')}</span></td>
      <td class="hide-mobile">${r.cuisine?`<span class="cuisine-badge">${escHtml(r.cuisine)}</span>`:''}</td>
      <td class="hide-mobile">${tagsHtml}</td>
      <td class="cell-servings hide-mobile">${r.servings}</td>
      <td class="cell-time hide-mobile">${r.prep_time?r.prep_time+'m':'—'}</td>
      <td class="cell-time hide-mobile">${r.cook_time?r.cook_time+'m':'—'}</td>
      <td><div class="cell-actions" onclick="event.stopPropagation()">
        <button class="btn-icon" title="Edit" onclick="openEditModal(${r.id})">${iconPencil()}</button>
        <button class="btn-icon danger" title="Delete" onclick="confirmDelete(${r.id},'${escAttr(r.title)}')">${iconTrash()}</button>
      </div></td>
    </tr>`;
  }).join('');
  document.querySelectorAll('.grid-table thead th[data-col]').forEach(th => {
    th.classList.toggle('sorted', th.dataset.col===state.sortCol);
    const icon = th.querySelector('.sort-icon');
    if (icon) icon.textContent = th.dataset.col===state.sortCol ? (state.sortDir===1?'↑':'↓') : '↕';
  });
}
function highlight(text, q) {
  const idx = text.toLowerCase().indexOf(q);
  if (idx===-1) return escHtml(text);
  return escHtml(text.slice(0,idx))+`<mark>${escHtml(text.slice(idx,idx+q.length))}</mark>`+escHtml(text.slice(idx+q.length));
}
function sortBy(col) { if(state.sortCol===col) state.sortDir*=-1; else { state.sortCol=col; state.sortDir=1; } renderGrid(); }

// ── Recipe full-screen view ───────────────────────────────────────────────────
async function openRecipe(id) {
  try {
    const recipe = await api(`/api/recipes/${id}`);
    state.currentRecipe = recipe;
    state.basePotions = recipe.servings;
    state.portions = recipe.servings;
    renderRecipeView(recipe);
    document.getElementById('recipeView').classList.add('open');
    document.body.style.overflow = 'hidden';
  } catch(e) { toast('Failed to load recipe', 'error'); }
}
function closeRecipeView() {
  document.getElementById('recipeView').classList.remove('open');
  document.body.style.overflow = '';
  state.currentRecipe = null;
}

function renderRecipeView(recipe) {
  const toMetric = state.unitSystem === 'metric';
  const scale = state.portions / state.basePotions;

  document.getElementById('rvTitle').textContent = recipe.title;
  const metaParts = [];
  if (recipe.category) metaParts.push(`<span class="chip ${catColor(recipe.category)}">${escHtml(recipe.category)}</span>`);
  if (recipe.cuisine) metaParts.push(`<span class="cuisine-badge">${escHtml(recipe.cuisine)}</span>`);
  (recipe.tags||[]).forEach(t => metaParts.push(`<span class="chip ${tagColor(t)}" style="font-size:11px;padding:2px 7px">${escHtml(t)}</span>`));
  if (recipe.prep_time) metaParts.push(`<span class="rv-meta-item">${iconClock()} Prep: ${recipe.prep_time}m</span>`);
  if (recipe.cook_time) metaParts.push(`<span class="rv-meta-item">${iconClock()} Cook: ${recipe.cook_time}m</span>`);
  document.getElementById('rvMeta').innerHTML = metaParts.join('');
  const descEl = document.getElementById('rvDesc');
  descEl.textContent = recipe.description || '';
  descEl.style.display = recipe.description ? '' : 'none';
  document.getElementById('rvPortionVal').textContent = state.portions;
  document.querySelectorAll('.unit-toggle button').forEach(btn => btn.classList.toggle('active', btn.dataset.unit===state.unitSystem));

  // ── Ingredients: grouped by section ──────────────────────────────────────
  const ings = recipe.ingredients || [];
  const sections = groupBySection(ings);
  let ingHtml = '';
  sections.forEach(({ section, items }) => {
    if (section) ingHtml += `<tr class="section-header-row"><td colspan="3">${escHtml(section)}</td></tr>`;
    items.forEach(ing => {
      let { qty, unit } = { qty: (ing.quantity||0)*scale, unit: ing.unit||'' };
      if (toMetric && unit) ({ qty, unit } = convertQty(qty, unit, true));
      ingHtml += `<tr>
        <td class="ing-qty">${qty ? formatQty(qty) : ''}</td>
        <td class="ing-unit">${escHtml(unit)}</td>
        <td class="ing-name">${escHtml(ing.name)}</td>
      </tr>`;
    });
  });
  document.getElementById('rvIngTableBody').innerHTML = ingHtml;

  // ── Steps: grouped by section ─────────────────────────────────────────────
  const steps = recipe.steps || [];
  const stepSections = groupBySection(steps, 'instruction');
  let stepsHtml = '';
  let globalNum = 0;
  stepSections.forEach(({ section, items }) => {
    if (section) stepsHtml += `<div class="rv-steps-section-label">${escHtml(section)}</div>`;
    items.forEach(step => {
      globalNum++;
      let txt = step.instruction;
      txt = toMetric ? convertTemperature(txt, true) : convertTemperature(txt, false);
      stepsHtml += `<div class="step-item"><div class="step-num">${globalNum}</div><div class="step-text">${escHtml(txt)}</div></div>`;
    });
  });
  document.getElementById('rvStepsList').innerHTML = stepsHtml;

  // Notes
  const notesSection = document.getElementById('rvNotesSection');
  const notesEl = document.getElementById('rvNotes');
  if (recipe.notes && recipe.notes.trim()) { notesEl.textContent = recipe.notes; notesSection.style.display=''; }
  else notesSection.style.display='none';
}

/** Group a flat array by their .section property */
function groupBySection(items, textKey='name') {
  const result = [];
  let current = null;
  for (const item of items) {
    const sec = item.section || '';
    if (!current || current.section !== sec) {
      current = { section: sec, items: [] };
      result.push(current);
    }
    current.items.push(item);
  }
  return result;
}

function changePortion(delta) {
  state.portions = Math.max(0.5, Math.round((state.portions+delta)*2)/2);
  if (state.currentRecipe) renderRecipeView(state.currentRecipe);
}
function setUnit(unit) { state.unitSystem=unit; localStorage.setItem('unitSystem',unit); if(state.currentRecipe) renderRecipeView(state.currentRecipe); }

// ── Recipe Form Modal ─────────────────────────────────────────────────────────
let formMode = 'manual';

function openCreateModal() {
  state.editingId = null;
  state.pendingUploadId = null;
  document.getElementById('modalTitle').textContent = 'New Recipe';
  resetForm();
  setFormMode('manual');
  addIngSection();   // start with one section
  addStepSection();  // start with one section
  openModal();
}
function setFormMode(mode) {
  formMode = mode;
  document.getElementById('tabManual').classList.toggle('active', mode==='manual');
  document.getElementById('tabUpload').classList.toggle('active', mode==='upload');
  document.getElementById('manualSection').style.display = mode==='manual' ? '' : 'none';
  document.getElementById('uploadSection').style.display = mode==='upload' ? '' : 'none';
  document.getElementById('saveBtn').style.display = mode==='manual' ? '' : 'none';
}
async function openEditModal(id) {
  try {
    const recipe = await api(`/api/recipes/${id}`);
    state.editingId = id;
    state.pendingUploadId = null;
    document.getElementById('modalTitle').textContent = 'Edit Recipe';
    resetForm();
    fillForm(recipe);
    setFormMode('manual');
    openModal();
  } catch(e) { toast('Failed to load recipe', 'error'); }
}
function openModal() { document.getElementById('formOverlay').classList.add('open'); document.body.style.overflow='hidden'; }
function closeModal() { document.getElementById('formOverlay').classList.remove('open'); document.body.style.overflow=''; }

function resetForm() {
  ['fTitle','fDesc','fCategory','fCuisine','fImageUrl','fNotes'].forEach(id => { const el=document.getElementById(id); if(el) el.value=''; });
  document.getElementById('fServings').value='4';
  document.getElementById('fPrepTime').value='';
  document.getElementById('fCookTime').value='';
  document.getElementById('fTagsInput').value='';
  document.getElementById('fTagsChips').innerHTML='';
  document.getElementById('ingBuilder').innerHTML='';
  document.getElementById('stepsBuilder').innerHTML='';
  document.getElementById('uploadDropZone').classList.remove('drag-over');
  document.getElementById('uploadPendingList').innerHTML='';
  clearErrors();
  currentFormTags=[];
}
let currentFormTags=[];
function renderFormTags() {
  document.getElementById('fTagsChips').innerHTML = currentFormTags.map((t,i)=>`
    <span class="form-tag-chip">${escHtml(t)}<button onclick="removeFormTag(${i})" title="Remove">&times;</button></span>`).join('');
}
function addFormTag() { const input=document.getElementById('fTagsInput'); const val=input.value.trim(); if(val&&!currentFormTags.includes(val)){currentFormTags.push(val);renderFormTags();} input.value=''; input.focus(); }
function removeFormTag(idx) { currentFormTags.splice(idx,1); renderFormTags(); }
function onTagInputKeydown(e) { if(e.key==='Enter'||e.key===','){e.preventDefault();addFormTag();} }

function fillForm(recipe) {
  document.getElementById('fTitle').value=recipe.title||'';
  document.getElementById('fDesc').value=recipe.description||'';
  document.getElementById('fCategory').value=recipe.category||'';
  document.getElementById('fCuisine').value=recipe.cuisine||'';
  document.getElementById('fServings').value=recipe.servings||4;
  document.getElementById('fPrepTime').value=recipe.prep_time||'';
  document.getElementById('fCookTime').value=recipe.cook_time||'';
  document.getElementById('fImageUrl').value=recipe.image_url||'';
  document.getElementById('fNotes').value=recipe.notes||'';
  currentFormTags=[...(recipe.tags||[])]; renderFormTags();

  // Build ingredient sections
  document.getElementById('ingBuilder').innerHTML='';
  const ingSections = groupBySection(recipe.ingredients||[]);
  if (ingSections.length===0) { addIngSection(); }
  else {
    ingSections.forEach(({ section, items }) => {
      addIngSection(section);
      items.forEach(ing => addIngredientRow(ing));
    });
  }

  // Build step sections
  document.getElementById('stepsBuilder').innerHTML='';
  const stepSections = groupBySection(recipe.steps||[]);
  if (stepSections.length===0) { addStepSection(); }
  else {
    stepSections.forEach(({ section, items }) => {
      addStepSection(section);
      items.forEach(step => addStepRow(step.instruction));
    });
  }
  updateStepNumbers();
}

// ── Ingredient Sections ───────────────────────────────────────────────────────
function addIngSection(sectionName='') {
  const builder = document.getElementById('ingBuilder');
  const block = document.createElement('div');
  block.className = 'builder-section';
  block.dataset.type = 'ing-section';
  block.innerHTML = `
    <div class="builder-section-header">
      <input type="text" class="section-name-input" placeholder="Section name (optional, e.g. For the sauce)" value="${escHtml(sectionName)}">
      <button class="btn-remove-section" onclick="removeBuilderSection(this)" title="Remove section">${iconX()}</button>
    </div>
    <div class="ing-rows"></div>
    <button class="btn-add-row btn-add-row-sm" onclick="addIngredientRow({}, this)">
      ${iconPlus()} Add ingredient
    </button>
  `;
  builder.appendChild(block);
  initSectionDrop(block, true);
  // Add one empty ingredient row if no specific ones passed
  if (!sectionName) addIngredientRow({}, block.querySelector('.btn-add-row-sm'));
}

const UNITS = ['','cup','cups','tbsp','tsp','fl oz','oz','lb','lbs','g','kg','ml','l','pinch','clove','cloves','slice','slices','bunch','can','bottle','package'];

function addIngredientRow(ing={}, triggerBtn=null) {
  // Find the closest section block, or the last one
  let section;
  if (triggerBtn) {
    section = triggerBtn.closest('.builder-section');
  } else {
    const sections = document.querySelectorAll('#ingBuilder .builder-section');
    section = sections[sections.length-1];
  }
  if (!section) { addIngSection(); return; }

  const container = section.querySelector('.ing-rows');
  const row = document.createElement('div');
  row.className = 'ing-row';
  const unitOpts = UNITS.map(u=>`<option value="${u}" ${u===(ing.unit||'')?'selected':''}>${u}</option>`).join('');
  row.innerHTML = `
    <div class="drag-handle" title="Drag to reorder">${iconGrip()}</div>
    <input type="number" class="form-input ing-qty-inp" placeholder="Qty" value="${ing.quantity||''}" min="0" step="any">
    <select class="form-select ing-unit-inp">${unitOpts}</select>
    <input type="text" class="form-input ing-name-inp" placeholder="Ingredient name" value="${escHtml(ing.name||'')}">
    <button class="btn-remove" onclick="this.closest('.ing-row').remove()" title="Remove">${iconX()}</button>
  `;
  // Insert before the add-button
  const addBtn = section.querySelector('.btn-add-row-sm');
  section.insertBefore(row, addBtn);
  initRowDrag(row);
}

// ── Step Sections ─────────────────────────────────────────────────────────────
function addStepSection(sectionName='') {
  const builder = document.getElementById('stepsBuilder');
  const block = document.createElement('div');
  block.className = 'builder-section';
  block.dataset.type = 'step-section';
  block.innerHTML = `
    <div class="builder-section-header">
      <input type="text" class="section-name-input" placeholder="Section name (optional, e.g. Make the dough)" value="${escHtml(sectionName)}">
      <button class="btn-remove-section" onclick="removeBuilderSection(this)" title="Remove section">${iconX()}</button>
    </div>
    <div class="step-rows"></div>
    <button class="btn-add-row btn-add-row-sm" onclick="addStepRow('', this)">
      ${iconPlus()} Add step
    </button>
  `;
  builder.appendChild(block);
  initSectionDrop(block, false);
  if (!sectionName) addStepRow('', block.querySelector('.btn-add-row-sm'));
}

function addStepRow(text='', triggerBtn=null) {
  let section;
  if (triggerBtn) {
    section = triggerBtn.closest('.builder-section');
  } else {
    const sections = document.querySelectorAll('#stepsBuilder .builder-section');
    section = sections[sections.length-1];
  }
  if (!section) { addStepSection(); return; }

  const container = section.querySelector('.step-rows');
  const row = document.createElement('div');
  row.className = 'step-row';
  row.innerHTML = `
    <div class="drag-handle" title="Drag to reorder">${iconGrip()}</div>
    <div class="step-row-num">?</div>
    <textarea placeholder="Describe this step…" rows="2">${escHtml(text)}</textarea>
    <button class="btn-remove" onclick="removeStep(this)" title="Remove">${iconX()}</button>
  `;
  const addBtn = section.querySelector('.btn-add-row-sm');
  section.insertBefore(row, addBtn);
  initRowDrag(row);
  updateStepNumbers();
}

function removeBuilderSection(btn) {
  const section = btn.closest('.builder-section');
  if (!section) return;
  const builder = section.parentElement;
  const siblings = builder.querySelectorAll('.builder-section');
  if (siblings.length <= 1) { toast('You need at least one section.', 'info'); return; }
  section.remove();
  updateStepNumbers();
}

function removeStep(btn) { btn.closest('.step-row').remove(); updateStepNumbers(); }

function updateStepNumbers() {
  let n = 0;
  document.querySelectorAll('#stepsBuilder .step-row').forEach(row => {
    n++;
    const el = row.querySelector('.step-row-num');
    if (el) el.textContent = n;
  });
}

// ── Drag & Drop for ingredient / step rows ────────────────────────────────────
let dragSrcRow = null;

function initRowDrag(row) {
  row.setAttribute('draggable', 'true');

  row.addEventListener('dragstart', e => {
    // Don't start drag when the user clicks an input, select, textarea, or button
    if (['INPUT','SELECT','TEXTAREA','BUTTON'].includes(e.target.tagName)) {
      e.preventDefault();
      return;
    }
    dragSrcRow = row;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
    requestAnimationFrame(() => row.classList.add('row-dragging'));
  });

  row.addEventListener('dragend', () => {
    row.classList.remove('row-dragging');
    clearDropIndicators();
    dragSrcRow = null;
  });

  row.addEventListener('dragover', e => {
    if (!dragSrcRow || dragSrcRow === row) return;
    if (!sameRowType(dragSrcRow, row)) return;
    e.preventDefault();
    e.stopPropagation();
    clearDropIndicators();
    const { top, height } = row.getBoundingClientRect();
    row.classList.add(e.clientY < top + height / 2 ? 'drop-before' : 'drop-after');
  });

  row.addEventListener('drop', e => {
    if (!dragSrcRow || dragSrcRow === row) return;
    if (!sameRowType(dragSrcRow, row)) return;
    e.preventDefault();
    e.stopPropagation();
    const { top, height } = row.getBoundingClientRect();
    if (e.clientY < top + height / 2) row.before(dragSrcRow);
    else row.after(dragSrcRow);
    clearDropIndicators();
    if (dragSrcRow.classList.contains('step-row')) updateStepNumbers();
  });
}

// Allow dropping onto a section's row container (handles empty sections and
// dragging past the last row in a section into the section below)
function initSectionDrop(section, isIng) {
  const container = section.querySelector(isIng ? '.ing-rows' : '.step-rows');

  container.addEventListener('dragover', e => {
    if (!dragSrcRow) return;
    if (dragSrcRow.classList.contains('ing-row') !== isIng) return;
    // Let individual row handlers take over when hovering a row directly
    if (e.target.closest('.ing-row, .step-row')) return;
    e.preventDefault();
    clearDropIndicators();
    container.classList.add('drop-in-section');
  });

  container.addEventListener('dragleave', e => {
    if (!container.contains(e.relatedTarget)) {
      container.classList.remove('drop-in-section');
    }
  });

  container.addEventListener('drop', e => {
    if (!dragSrcRow) return;
    if (dragSrcRow.classList.contains('ing-row') !== isIng) return;
    if (e.target.closest('.ing-row, .step-row')) return;
    e.preventDefault();
    container.classList.remove('drop-in-section');
    // Append dragged row at the end of this section
    section.insertBefore(dragSrcRow, section.querySelector('.btn-add-row-sm'));
    if (!isIng) updateStepNumbers();
  });
}

function sameRowType(a, b) {
  return a.classList.contains('ing-row') === b.classList.contains('ing-row');
}

function clearDropIndicators() {
  document.querySelectorAll('.drop-before, .drop-after, .drop-in-section').forEach(el => {
    el.classList.remove('drop-before', 'drop-after', 'drop-in-section');
  });
}

// ── Collect form data ─────────────────────────────────────────────────────────
function collectFormData() {
  const ingredients = [];
  document.querySelectorAll('#ingBuilder .builder-section').forEach(sec => {
    const sectionName = sec.querySelector('.section-name-input')?.value.trim() || '';
    sec.querySelectorAll('.ing-row').forEach(row => {
      const name = row.querySelector('.ing-name-inp').value.trim();
      if (name) ingredients.push({
        name,
        quantity: parseFloat(row.querySelector('.ing-qty-inp').value) || null,
        unit: row.querySelector('.ing-unit-inp').value,
        section: sectionName,
      });
    });
  });

  const steps = [];
  document.querySelectorAll('#stepsBuilder .builder-section').forEach(sec => {
    const sectionName = sec.querySelector('.section-name-input')?.value.trim() || '';
    sec.querySelectorAll('.step-row textarea').forEach(ta => {
      const txt = ta.value.trim();
      if (txt) steps.push({ instruction: txt, section: sectionName });
    });
  });

  return { ingredients, steps };
}

// ── Save ──────────────────────────────────────────────────────────────────────
function clearErrors() { document.querySelectorAll('.form-error').forEach(el=>el.remove()); document.querySelectorAll('.error').forEach(el=>el.classList.remove('error')); }
function showError(inputId, msg) {
  const input=document.getElementById(inputId); if(!input) return;
  input.classList.add('error');
  const err=document.createElement('span'); err.className='form-error'; err.textContent=msg;
  input.parentNode.appendChild(err);
}

async function saveRecipe() {
  clearErrors();
  const title = document.getElementById('fTitle').value.trim();
  if (!title) { showError('fTitle','Recipe title is required.'); document.getElementById('fTitle').focus(); return; }

  const { ingredients, steps } = collectFormData();
  const body = {
    title,
    description: document.getElementById('fDesc').value.trim(),
    category: document.getElementById('fCategory').value.trim(),
    cuisine: document.getElementById('fCuisine').value.trim(),
    servings: parseFloat(document.getElementById('fServings').value)||4,
    prep_time: parseInt(document.getElementById('fPrepTime').value)||null,
    cook_time: parseInt(document.getElementById('fCookTime').value)||null,
    image_url: document.getElementById('fImageUrl').value.trim(),
    notes: document.getElementById('fNotes').value.trim(),
    tags: [...currentFormTags],
    ingredients, steps,
  };

  const saveBtn = document.getElementById('saveBtn');
  saveBtn.disabled=true; saveBtn.textContent='Saving…';
  try {
    if (state.editingId) {
      await api(`/api/recipes/${state.editingId}`, { method:'PUT', body:JSON.stringify(body) });
      toast('Recipe updated!', 'success');
    } else {
      await api('/api/recipes', { method:'POST', body:JSON.stringify(body) });
      toast('Recipe created!', 'success');
    }
    // Clean up pending upload file if this recipe came from an upload
    if (state.pendingUploadId) {
      await api(`/api/pending/${state.pendingUploadId}`, { method:'DELETE' }).catch(() => {});
      state.pendingUploadId = null;
    }
    closeModal();
    await loadAll();
    if (state.editingId && state.currentRecipe?.id===state.editingId) await openRecipe(state.editingId);
  } catch(e) { toast(e.message||'Failed to save','error'); }
  finally { saveBtn.disabled=false; saveBtn.textContent='Save Recipe'; }
}

// ── Export TXT ────────────────────────────────────────────────────────────────
function exportRecipeTxt() {
  const recipe = state.currentRecipe;
  if (!recipe) return;
  const lines = [];
  const sep = (char='─', len=60) => char.repeat(len);
  lines.push(recipe.title.toUpperCase()); lines.push(sep('═')); lines.push('');
  const meta = [];
  if (recipe.category) meta.push(`Category : ${recipe.category}`);
  if (recipe.cuisine)  meta.push(`Cuisine  : ${recipe.cuisine}`);
  if (recipe.servings) meta.push(`Serves   : ${recipe.servings}`);
  if (recipe.prep_time) meta.push(`Prep     : ${recipe.prep_time} min`);
  if (recipe.cook_time) meta.push(`Cook     : ${recipe.cook_time} min`);
  if ((recipe.tags||[]).length) meta.push(`Tags     : ${recipe.tags.join(', ')}`);
  lines.push(...meta); if (meta.length) lines.push('');
  if (recipe.description) { lines.push(recipe.description); lines.push(''); }

  lines.push('INGREDIENTS'); lines.push(sep());
  const ingSections = groupBySection(recipe.ingredients||[]);
  ingSections.forEach(({ section, items }) => {
    if (section) { lines.push(''); lines.push(`[ ${section} ]`); }
    items.forEach(ing => {
      const parts = [ing.quantity?formatQty(ing.quantity):'', ing.unit||'', ing.name].filter(Boolean);
      lines.push(`  • ${parts.join(' ')}`);
    });
  });
  lines.push('');

  lines.push('INSTRUCTIONS'); lines.push(sep());
  const stepSections = groupBySection(recipe.steps||[]);
  let n = 0;
  stepSections.forEach(({ section, items }) => {
    if (section) { lines.push(''); lines.push(`[ ${section} ]`); }
    items.forEach(step => { n++; lines.push(wrapText(`${n}. ${step.instruction}`, 70, '   ')); lines.push(''); });
  });

  if (recipe.notes && recipe.notes.trim()) {
    lines.push('NOTES'); lines.push(sep());
    lines.push(wrapText(recipe.notes.trim(), 70, '')); lines.push('');
  }
  lines.push(sep()); lines.push(`Exported from RecipeVault on ${new Date().toLocaleDateString()}`);

  const content = lines.join('\n');
  const filename = recipe.title.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'')+'.txt';
  const blob = new Blob([content],{type:'text/plain;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href=url; a.download=filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  toast(`Saved as "${filename}"`, 'success');
}
function wrapText(text, maxLen, indent) {
  const words=text.split(' '); const lines=[]; let cur='';
  for (const w of words) {
    if ((cur+' '+w).trim().length>maxLen && cur) { lines.push(cur); cur=indent+w; }
    else cur = cur ? cur+' '+w : w;
  }
  if (cur) lines.push(cur);
  return lines.join('\n');
}

// ── Delete ────────────────────────────────────────────────────────────────────
let pendingDeleteId = null;
function confirmDelete(id, name) { pendingDeleteId=id; document.getElementById('deleteRecipeName').textContent=name; document.getElementById('confirmOverlay').classList.add('open'); document.body.style.overflow='hidden'; }
function closeConfirm() { document.getElementById('confirmOverlay').classList.remove('open'); document.body.style.overflow=''; pendingDeleteId=null; }
async function executeDelete() {
  if (!pendingDeleteId) return;
  try {
    await api(`/api/recipes/${pendingDeleteId}`, {method:'DELETE'});
    closeConfirm();
    if (state.currentRecipe?.id===pendingDeleteId) closeRecipeView();
    toast('Recipe deleted.','info');
    await loadAll();
  } catch(e) { toast('Failed to delete recipe','error'); }
}

// ── Upload tab ────────────────────────────────────────────────────────────────
async function initUploadTab() { await loadUploadPendingList(); }

async function loadUploadPendingList() {
  const list = await api('/api/pending').catch(()=>[]);
  const container = document.getElementById('uploadPendingList');
  if (list.length===0) { container.innerHTML=`<p style="font-size:13px;color:var(--text-3);text-align:center;padding:16px 0">No uploaded files yet.</p>`; return; }
  container.innerHTML = list.map(p=>`
    <div class="pending-item">
      <div class="pending-item-info"><span class="pending-icon">📄</span>
        <div><div class="pending-name">${escHtml(p.filename)}</div><div class="pending-date">${new Date(p.uploaded_at).toLocaleString()}</div></div>
      </div>
      <div class="pending-actions">
        <button class="btn btn-secondary" style="padding:5px 10px;font-size:12px" onclick="openUploadReview(${p.id})">Review</button>
        <button class="btn-icon danger" onclick="discardPending(${p.id})">${iconTrash()}</button>
      </div>
    </div>`).join('');
}

async function handleModalFileUpload(input) {
  const file=input.files[0]; if(!file) return;
  if(!file.name.endsWith('.txt')){toast('Only .txt files are supported','error');return;}
  const formData=new FormData(); formData.append('file',file); input.value='';
  try {
    const res=await fetch('/api/upload',{method:'POST',body:formData});
    const data=await res.json();
    if(!res.ok){toast(data.error||'Upload failed','error');return;}
    toast(`"${data.filename}" uploaded`,'success'); loadUploadPendingList();
  } catch(e) { toast('Upload failed','error'); }
}

// Parse a raw text file into a recipe object for fillForm()
function parseUploadText(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const recipe = {
    title: '', description: '', category: '', cuisine: '',
    servings: 4, prep_time: null, cook_time: null,
    image_url: '', tags: [], ingredients: [], steps: [], notes: '',
  };
  if (!lines.length) return recipe;

  recipe.title = lines[0];

  const ingIdx   = lines.findIndex(l => /^ingredients?:/i.test(l));
  const stepIdx  = lines.findIndex(l => /^(instructions?|directions?|steps?|method):/i.test(l));
  const notesIdx = lines.findIndex(l => /^notes?:/i.test(l));

  // description: lines between title and first recognised section
  const firstSection = [ingIdx, stepIdx, notesIdx]
    .filter(i => i > 0)
    .sort((a, b) => a - b)[0] ?? lines.length;
  if (firstSection > 1) recipe.description = lines.slice(1, firstSection).join(' ');

  // ingredients (flat, placed in a single unnamed section)
  if (ingIdx !== -1) {
    const end = [stepIdx, notesIdx].filter(i => i > ingIdx).sort((a,b)=>a-b)[0] ?? lines.length;
    recipe.ingredients = lines.slice(ingIdx + 1, end).map(line => {
      line = line.replace(/^[-•*]\s*/, '').trim();
      const m = line.match(/^([\d¼½¾⅓⅔⅛/.]+)\s+(\w+)\s+(.+)$/);
      return m
        ? { quantity: parseFloat(m[1]) || null, unit: m[2], name: m[3], section: '' }
        : { quantity: null, unit: '', name: line, section: '' };
    }).filter(i => i.name);
  }

  // steps (flat, placed in a single unnamed section)
  if (stepIdx !== -1) {
    const end = notesIdx > stepIdx ? notesIdx : lines.length;
    recipe.steps = lines.slice(stepIdx + 1, end)
      .map(l => ({ instruction: l.replace(/^\d+[.)]\s*/, '').trim(), section: '' }))
      .filter(s => s.instruction);
  }

  // notes
  if (notesIdx !== -1) {
    recipe.notes = lines.slice(notesIdx + 1).join('\n');
  }

  return recipe;
}

// Open a pending file for review: parse it and load into the manual form
async function openUploadReview(id) {
  try {
    const data = await api(`/api/pending/${id}`);
    state.pendingUploadId = id;
    resetForm();
    const parsed = parseUploadText(data.raw_text);
    fillForm(parsed);
    setFormMode('manual');
    document.getElementById('modalTitle').textContent = `Review: ${data.filename}`;
    toast('File loaded — review and adjust, then save', 'info');
  } catch(e) { toast('Failed to load file', 'error'); }
}

async function discardPending(id) {
  try {
    await api(`/api/pending/${id}`, {method:'DELETE'});
    toast('File discarded.','info');
    loadUploadPendingList();
  } catch(e) { toast('Failed to discard','error'); }
}

// ── Toasts ────────────────────────────────────────────────────────────────────
function toast(msg, type='info') {
  const icons = {
    success:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z" clip-rule="evenodd"/></svg>`,
    error:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-8-5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5A.75.75 0 0 1 10 5Zm0 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clip-rule="evenodd"/></svg>`,
    info:`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Zm-7-4a1 1 0 1 1-2 0 1 1 0 0 1 2 0ZM9 9a.75.75 0 0 0 0 1.5h.253a.25.25 0 0 1 .244.304l-.459 2.066A1.75 1.75 0 0 0 10.747 15H11a.75.75 0 0 0 0-1.5h-.253a.25.25 0 0 1-.244-.304l.459-2.066A1.75 1.75 0 0 0 9.253 9H9Z" clip-rule="evenodd"/></svg>`,
  };
  const el=document.createElement('div'); el.className=`toast ${type}`;
  el.innerHTML=`<span class="toast-icon">${icons[type]||icons.info}</span><span>${escHtml(msg)}</span>`;
  document.getElementById('toast-container').appendChild(el);
  requestAnimationFrame(()=>requestAnimationFrame(()=>el.classList.add('show')));
  setTimeout(()=>{el.classList.remove('show');el.classList.add('hide');setTimeout(()=>el.remove(),300);},3500);
}

// ── Icons ─────────────────────────────────────────────────────────────────────
const iconPencil = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path d="m5.433 13.917 1.262-3.155A4 4 0 0 1 7.58 9.42l6.92-6.918a2.121 2.121 0 0 1 3 3l-6.92 6.918c-.383.383-.84.685-1.343.886l-3.154 1.262a.5.5 0 0 1-.65-.65Z"/><path d="M3.5 5.75c0-.69.56-1.25 1.25-1.25H10A.75.75 0 0 0 10 3H4.75A2.75 2.75 0 0 0 2 5.75v9.5A2.75 2.75 0 0 0 4.75 18h9.5A2.75 2.75 0 0 0 17 15.25V10a.75.75 0 0 0-1.5 0v5.25c0 .69-.56 1.25-1.25 1.25h-9.5c-.69 0-1.25-.56-1.25-1.25v-9.5Z"/></svg>`;
const iconTrash = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z" clip-rule="evenodd"/></svg>`;
const iconX = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"/></svg>`;
const iconClock = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" style="width:13px;height:13px"><path fill-rule="evenodd" d="M1 8a7 7 0 1 1 14 0A7 7 0 0 1 1 8Zm7-4a.75.75 0 0 1 .75.75v3.5h2a.75.75 0 0 1 0 1.5h-2.75A.75.75 0 0 1 7.25 9V4.75A.75.75 0 0 1 8 4Z" clip-rule="evenodd"/></svg>`;
const iconPlus = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path d="M10.75 4.75a.75.75 0 0 0-1.5 0v4.5h-4.5a.75.75 0 0 0 0 1.5h4.5v4.5a.75.75 0 0 0 1.5 0v-4.5h4.5a.75.75 0 0 0 0-1.5h-4.5v-4.5Z"/></svg>`;
const iconGrip = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" style="width:14px;height:14px"><path d="M7 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM7 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM7 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"/></svg>`;

// ── Utilities ─────────────────────────────────────────────────────────────────
function escHtml(str) { return String(str??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;'); }
function escAttr(str) { return String(str??'').replace(/'/g,"\\'"); }

let searchTimer;
function onSearch(val) { clearTimeout(searchTimer); searchTimer=setTimeout(()=>{state.searchQuery=val;loadRecipes();},250); }

// ── Init ──────────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  loadAll();
  document.getElementById('searchInput').addEventListener('input', e=>onSearch(e.target.value));
  document.querySelectorAll('.grid-table thead th[data-col]').forEach(th=>th.addEventListener('click',()=>sortBy(th.dataset.col)));
  document.querySelectorAll('.unit-toggle button').forEach(btn=>btn.addEventListener('click',()=>setUnit(btn.dataset.unit)));
  document.getElementById('rvPortionMinus').addEventListener('click',()=>changePortion(-0.5));
  document.getElementById('rvPortionPlus').addEventListener('click',()=>changePortion(0.5));
  document.getElementById('rvEditBtn').addEventListener('click',()=>{if(state.currentRecipe) openEditModal(state.currentRecipe.id);});
  document.getElementById('rvDeleteBtn').addEventListener('click',()=>{if(state.currentRecipe) confirmDelete(state.currentRecipe.id,state.currentRecipe.title);});
  document.getElementById('rvCloseBtn').addEventListener('click',closeRecipeView);

  document.getElementById('confirmOverlay').addEventListener('click', e=>{if(e.target===e.currentTarget) closeConfirm();});

  // Upload drag-and-drop
  const dz=document.getElementById('uploadDropZone');
  if(dz){
    dz.addEventListener('dragover',e=>{e.preventDefault();dz.classList.add('drag-over');});
    dz.addEventListener('dragleave',()=>dz.classList.remove('drag-over'));
    dz.addEventListener('drop',e=>{
      e.preventDefault();dz.classList.remove('drag-over');
      const file=e.dataTransfer.files[0];
      if(file){const input=document.getElementById('modalFileInput');const dt=new DataTransfer();dt.items.add(file);input.files=dt.files;handleModalFileUpload(input);}
    });
  }
});

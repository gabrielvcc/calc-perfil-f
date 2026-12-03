import { authorizedFetch, getProfile, canUse } from './auth-client.js';
import { pressureLabels } from './graph-labels.js';
import { setupMemory } from './graph-memory.js';
import { isTransom, sectionProperties, plotData, finishChart } from './graph-model.js';
import { technicalChartOptions } from './graph-technical.js';

const palette = ['#2176c1', '#d94b45', '#dc9c17', '#23966f', '#e9712a', '#22a9b7', '#a855c7', '#9ba720', '#4656c7', '#e55b9d', '#607d8b', '#744b38'];
const defaultPressures = [600, 800, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2400];
let root, chart, config, profiles = [], result = null, generatedTitle = '', selectedProfile = null;
let openedGraph = null, snapshotSource = null, editedProfile = null, image = '', revision = 0, imageRevision = 0;
let exporting = false, generatedRevision = -1;
let pressureItems = [], pressureColorMode = 'colorful', pressureBaseColor = '#2176c1';
let layoutRefresh = 0, memory;
let sectionRevision = 0, sectionTimer;
const yTicks = new Map();
const $ = (selector) => root.querySelector(selector);
const fmt = (value) => value == null ? '—' : Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const description = (profile) => profile?.description ?? profile?.name ?? '';

function navigation() {
  root.querySelectorAll('[data-graph-app]').forEach((link) => { link.hidden = !canUse(link.dataset.graphApp); });
}

function layoutChoices() {
  const select = $('#graphLayout'), previous = select.value || 'standard';
  const profile = getProfile();
  const choices = (config.layouts || [{ id: 'standard', name: 'Padrão do site' }]).filter((item) => item.id === 'standard' || profile?.admin || profile?.graph_layouts?.[item.id] === true);
  select.replaceChildren(...choices.map((item) => new Option(item.name, item.id)));
  select.value = choices.some((item) => item.id === previous) ? previous : 'standard';
  if (select.value !== previous) { dirty(); message('O layout anterior não está mais liberado. Selecione um layout disponível e gere novamente.'); }
}

async function refreshLayouts() {
  const current = ++layoutRefresh;
  try {
    const data = await api('config');
    if (current !== layoutRefresh) return;
    config.layouts = data.layouts; layoutChoices();
  } catch (error) { message(error.message, true); }
}

async function api(path, method = 'GET', payload) {
  const response = await authorizedFetch(`/graphics/${path}`, { method, ...(payload ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : {}) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Não foi possível acessar o gerador de gráficos.');
  return data;
}

function message(text, error = false) {
  const element = $('#graphMessage');
  element.hidden = !text; element.textContent = text;
  element.classList.toggle('is-error', error);
}

function action(text, icon, callback) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'secondary-btn';
  const symbol = document.createElement('i'); symbol.dataset.lucide = icon; symbol.setAttribute('aria-hidden', 'true');
  button.append(symbol, text);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { await callback(); } catch (error) { message(error.message, true); }
    finally { button.disabled = false; }
  });
  return button;
}

function tab(name) {
  root.querySelectorAll('[data-graph-tab]').forEach((button) => {
    const active = button.dataset.graphTab === name;
    button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1;
    root.querySelector(`#${button.getAttribute('aria-controls')}`).hidden = !active;
  });
  if (name === 'generator') requestAnimationFrame(() => chart?.resize());
  if (name === 'saved') loadSaved().catch((error) => message(error.message, true));
}

function dirty() {
  revision += 1;
  memory?.set(null);
  if (result) $('#graphStatus').textContent = 'Parâmetros alterados · gere novamente';
  for (const id of ['saveGraph', 'copyGraph', 'downloadGraph']) $(`#${id}`).disabled = true;
}

function pressureError(text = '') {
  $('#graphPressureError').textContent = text;
  $('#graphPressureError').hidden = !text;
  $('#graphPressureInput').setAttribute('aria-invalid', String(Boolean(text)));
}

function schemeColors(count) {
  if (pressureColorMode === 'colorful') return Array.from({ length: count }, (_, i) => palette[i % palette.length]);
  const rgb = [1, 3, 5].map((start) => parseInt(pressureBaseColor.slice(start, start + 2), 16));
  return Array.from({ length: count }, (_, i) => {
    const position = count > 1 ? (2 * i / (count - 1)) - 1 : 0;
    const target = position < 0 ? 0 : 255, amount = Math.abs(position) * (position < 0 ? 0.55 : 0.5);
    return '#' + rgb.map((channel) => Math.round(channel + (target - channel) * amount).toString(16).padStart(2, '0')).join('');
  });
}

function renderPressureTags() {
  const list = $('#graphPressureTags'); list.replaceChildren();
  pressureItems.forEach((item, index) => {
    const tag = document.createElement('li'); tag.className = 'pressure-tag'; tag.dataset.pressure = item.pressure;
    const label = document.createElement('label'), color = document.createElement('input'), text = document.createElement('span');
    color.type = 'color'; color.value = item.color; color.defaultValue = item.color;
    color.setAttribute('aria-label', `Cor de ${fmt(item.pressure)} Pa`); color.title = `Cor de ${fmt(item.pressure)} Pa`;
    color.addEventListener('input', (event) => { event.stopPropagation(); item.color = color.value; item.custom = true; dirty(); });
    text.textContent = `${fmt(item.pressure)} Pa`; label.append(color, text);
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'pressure-remove';
    remove.title = `Remover ${fmt(item.pressure)} Pa`; remove.setAttribute('aria-label', remove.title);
    const icon = document.createElement('i'); icon.dataset.lucide = 'x'; icon.setAttribute('aria-hidden', 'true'); remove.append(icon);
    remove.addEventListener('click', () => {
      pressureItems = pressureItems.filter((entry) => entry !== item);
      updatePressurePalette(); pressureError(); dirty();
      const next = list.children[Math.min(index, list.children.length - 1)];
      (next?.querySelector('button') || $('#graphPressureInput')).focus();
    });
    tag.append(label, remove); list.append(tag);
  });
  root.querySelectorAll('[data-pressure-palette]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.pressurePalette === pressureColorMode)));
  $('#graphBaseColorControl').hidden = pressureColorMode !== 'gradient';
  $('#graphBaseColor').value = pressureBaseColor;
  window.lucide?.createIcons();
}

function updatePressurePalette(reset = false) {
  const generated = schemeColors(pressureItems.length);
  pressureItems.forEach((item, index) => {
    if (reset || (pressureColorMode === 'gradient' && !item.custom)) item.color = generated[index];
    if (reset) item.custom = false;
  });
  renderPressureTags();
}

function restorePressures(parameters = {}) {
  pressureColorMode = parameters.color_mode || 'colorful';
  pressureBaseColor = parameters.base_color || '#2176c1';
  const values = parameters.pressures || defaultPressures, generated = schemeColors(values.length);
  pressureItems = values.map((pressure, i) => {
    const color = parameters.colors?.[i] || generated[i];
    return { pressure, color, custom: color.toLowerCase() !== generated[i] };
  });
  $('#graphPressureInput').value = ''; pressureError(); renderPressureTags();
}

function addPressure(focus = true) {
  const input = $('#graphPressureInput'), value = input.valueAsNumber;
  let error = '';
  if (!Number.isFinite(value) || value <= 0 || value > 100000) error = 'Informe uma pressão maior que zero e de até 100.000 Pa.';
  else if (pressureItems.some((item) => item.pressure === value)) error = 'Essa pressão já foi adicionada.';
  else if (pressureItems.length >= 20) error = 'Use no máximo 20 pressões.';
  pressureError(error);
  if (error) { input.focus(); return false; }
  const color = palette.find((entry) => !pressureItems.some((item) => item.color === entry)) || palette[pressureItems.length % palette.length];
  pressureItems.push({ pressure: value, color, custom: false });
  pressureItems.sort((a, b) => a.pressure - b.pressure);
  input.value = ''; updatePressurePalette(); dirty();
  if (focus) input.focus();
  return true;
}

function updateAxes() {
  const horizontal = isTransom(selectedProfile);
  if (!horizontal) $('#graphForm').elements.auto_span.checked = false;
  $('#graphForm').elements.auto_span.disabled = !horizontal;
  const auto = $('#graphForm').elements.auto_span.checked;
  $('#autoSpanControl').hidden = !horizontal;
  $('#graphXAxis legend').textContent = horizontal ? 'Largura (mm)' : 'Largura da folha (mm)';
  $('#graphYAxis legend').textContent = horizontal ? 'Pressão de ensaio (Pa)' : 'Altura do perfil (mm)';
  for (const axis of ['x', 'y']) {
    const ticksOnly = auto || (axis === 'y' && horizontal);
    for (const key of ['min', 'max']) $('#graphForm').elements[axis + '_' + key].closest('label').hidden = ticksOnly;
    $('#graphForm').elements[axis + '_tick'].closest('.graph-triple').classList.toggle('ticks-only', ticksOnly);
  }
  $('#graphStep').hidden = horizontal;
}

function parameters() {
  const form = $('#graphForm');
  const horizontal = isTransom(selectedProfile), auto = horizontal && form.elements.auto_span.checked;
  const keys = ['line_width', 'x_tick', 'y_tick'];
  if (!auto) keys.push('x_min', 'x_max');
  if (!horizontal && !auto) keys.push('y_min', 'y_max');
  if (!horizontal) keys.push('sample_step');
  const data = Object.fromEntries(keys.map((key) => [key, Number(form.elements[key].value)]));
  data.auto_span = auto;
  return { ...data, pressures: pressureItems.map((item) => item.pressure), colors: pressureItems.map((item) => item.color), color_mode: pressureColorMode, base_color: pressureBaseColor, layout: $('#graphLayout').value, grid: form.elements.grid.checked, legend: form.elements.legend.checked };
}

function payload() {
  const settings = parameters();
  return { ...(snapshotSource ? { saved_id: snapshotSource } : { profile_id: $('#graphProfile').value }), parameters: settings, title: $('#graphTitle').value.trim() || selectedProfile?.code || 'Gráfico de resistência' };
}

function preview(profile) {
  const field = $('#graphForm').elements.y_tick;
  if (selectedProfile) yTicks.set(isTransom(selectedProfile), field.value);
  selectedProfile = profile;
  field.value = yTicks.get(isTransom(profile)) ?? field.defaultValue;
  $('#graphForm').elements.auto_span.checked = isTransom(profile);
  updateAxes();
  memory?.set(null);
  result = null; generatedRevision = -1; generatedTitle = '';
  $('#spanResults').hidden = true;
  $('#graphStatus').textContent = 'Nenhum gráfico gerado';
  $('#graphModel').textContent = '';
  $('#profileChart').setAttribute('aria-label', 'Nenhum gráfico gerado');
  chart?.setOption(chartOptions(null), true);
  $('#graphProfileInfo').hidden = !profile;
  $('#graphProfileProperties').replaceChildren();
  $('#graphProfileDescription').textContent = description(profile);
  $('#graphProfileDescription').hidden = !description(profile);
  const classification = [profile?.manufacturer, profile?.line, config.profile_types[profile?.profile_type]].filter(Boolean).join(' · ');
  $('#graphProfileClassification').textContent = classification;
  $('#graphProfileClassification').hidden = !classification;
  $('#graphProfileImage').hidden = !profile?.image;
  if (profile?.image) $('#graphProfileImage').src = profile.image;
  else $('#graphProfileImage').removeAttribute('src');
  if (!profile) return;
  const { j, w, inertia, modulus } = sectionProperties(profile);
  if (isTransom(profile) && (inertia == null || modulus == null)) $('#graphModel').textContent = 'Travessa sem Jy ou Wy: o administrador precisa completar o cadastro do eixo Y.';
  for (const [label, value, unit] of [[j, inertia, 'mm⁴'], [w, modulus, 'mm³'], ['Peso', profile.weight, 'kg/m'], ['Área', profile.area, 'mm²']]) {
    const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label; dd.textContent = `${fmt(value)} ${unit}`; row.append(dt, dd); $('#graphProfileProperties').append(row);
  }
}

async function chooseProfile(id) {
  snapshotSource = null; openedGraph = null; dirty();
  preview(null);
  if (!id) return;
  const profile = await api(`profiles/${id}`);
  if (snapshotSource || id !== $('#graphProfile').value) return;
  preview(profile);
}

function renderCatalogue() {
  const list = $('#graphProfilesList'); list.replaceChildren();
  const term = $('#profileSearch').value.toLocaleLowerCase('pt-BR');
  const visible = profiles.filter((profile) => [profile.code, description(profile), profile.line, profile.manufacturer, config.profile_types[profile.profile_type], profile.alloy].filter(Boolean).join(' ').toLocaleLowerCase('pt-BR').includes(term));
  if (!visible.length) { const cell = list.insertRow().insertCell(); cell.colSpan = 9; cell.textContent = 'Nenhum perfil encontrado.'; }
  visible.forEach((profile) => {
    const row = list.insertRow(), identity = row.insertCell(), code = document.createElement('strong'), name = document.createElement('small');
    code.textContent = profile.code; name.textContent = description(profile); identity.append(code, name);
    const classification = row.insertCell(), line = document.createElement('strong'), manufacturer = document.createElement('small');
    line.textContent = profile.line || '—'; manufacturer.textContent = profile.manufacturer || ''; classification.append(line, manufacturer);
    row.insertCell().textContent = config.profile_types[profile.profile_type] || '—';
    const { j, w, inertia, modulus } = sectionProperties(profile);
    for (const value of [profile.alloy, `${j}: ${fmt(inertia)}`, `${w}: ${fmt(modulus)}`, fmt(profile.weight), fmt(profile.area)]) row.insertCell().textContent = value;
    const actions = row.insertCell();
    actions.append(action('Usar', 'mouse-pointer-2', async () => { $('#graphProfile').value = profile.id; await chooseProfile(profile.id); tab('generator'); }));
    if (getProfile()?.admin) {
      actions.append(action('Editar', 'pencil', () => editProfile(profile.id)));
      actions.append(action('Excluir', 'trash-2', async () => {
        if (!confirm(`Excluir o perfil ${profile.code}? Gráficos salvos manterão os dados originais.`)) return;
        await api(`profiles/${profile.id}`, 'DELETE');
        if ($('#graphProfile').value === profile.id && !snapshotSource) { preview(null); dirty(); }
        await loadProfiles(); message('Perfil excluído.');
      }));
    }
  });
  window.lucide?.createIcons();
}

async function loadProfiles() {
  profiles = (await api('profiles')).profiles;
  const select = $('#graphProfile'), current = select.value;
  select.replaceChildren(new Option('Selecione um perfil', ''));
  profiles.forEach((profile) => select.add(new Option([profile.code, profile.line, profile.manufacturer].filter(Boolean).join(' · '), profile.id)));
  if (snapshotSource && selectedProfile && !profiles.some((profile) => profile.id === current)) select.add(new Option(`${selectedProfile.code} · salvo`, current));
  select.value = current;
  renderCatalogue();
}

function chartOptions(data, title) {
  data = plotData(data);
  const { j, w, inertia, modulus } = sectionProperties(data?.profile);
  const horizontal = isTransom(data?.profile || selectedProfile);
  if (data?.layout?.kind === 'technical') return technicalChartOptions(data, { width: $('#profileChart').clientWidth, height: $('#profileChart').clientHeight, colors: data.parameters.colors.length ? data.parameters.colors : palette });
  const p = data?.parameters || { x_min: 600, x_max: 1500, x_tick: 100, y_min: horizontal ? 0 : 2200, y_max: horizontal ? 2500 : 5500, y_tick: 200, grid: true, legend: true, colors: [] };
  const mobile = $('#profileChart').clientWidth < 550;
  const labels = data ? pressureLabels(data, { width: $('#profileChart').clientWidth - (mobile ? 80 : 121), height: $('#profileChart').clientHeight - (p.legend ? 200 : 165), fontSize: mobile ? 9 : 10 }) : [];
  return finishChart({
    animation: false, backgroundColor: '#ffffff', color: p.colors.length ? p.colors : palette,
    textStyle: { fontFamily: 'Poppins, sans-serif', color: '#47535c' },
    title: { text: title || 'Limites de utilização', subtext: data ? `${data.profile.code} · ${data.profile.alloy} · ${j} ${fmt(inertia)} mm⁴ · ${w} ${fmt(modulus)} mm³` : '', left: 'center', top: 14, textStyle: { fontSize: mobile ? 15 : 18, width: Math.max(160, $('#profileChart').clientWidth - 40), overflow: 'truncate' }, subtextStyle: { fontSize: mobile ? 9 : 11, width: Math.max(200, $('#profileChart').clientWidth - 40), overflow: 'break' } },
    grid: { left: mobile ? 56 : 76, right: mobile ? 24 : 45, top: p.legend ? 135 : 100, bottom: 65 },
    legend: { show: p.legend, type: 'scroll', top: 78, left: 24, right: 24, itemWidth: 22, itemHeight: 3, textStyle: { fontSize: 11 } },
    tooltip: { trigger: 'axis', renderMode: 'richText', axisPointer: { type: 'cross', label: { precision: 0 } }, formatter: (items) => items.map((item) => `${item.seriesName}: ${fmt(item.value[1])} mm · ${data.criteria[item.value[2]]}`).join('\n') },
    xAxis: { type: 'value', name: horizontal ? 'Largura (mm)' : 'Largura da folha (mm)', nameLocation: 'middle', nameGap: 38, min: p.x_min, max: p.x_max, interval: p.x_tick, axisLabel: { fontSize: 10, hideOverlap: true, padding: [0, 4], formatter: fmt }, splitLine: { show: p.grid, lineStyle: { color: '#e4e8ec' } }, axisLine: { show: true, lineStyle: { color: '#aeb8c0' } } },
    yAxis: { type: 'value', name: horizontal ? 'Pressão de ensaio (Pa)' : 'Altura do perfil (mm)', nameLocation: 'middle', nameGap: 45, nameTextStyle: { fontSize: 10 }, min: p.y_min, max: p.y_max, interval: p.y_tick, axisLabel: { fontSize: 10, hideOverlap: true, formatter: fmt }, splitLine: { show: p.grid, lineStyle: { color: '#e4e8ec' } } },
    series: (data?.curves || []).map((curve, index) => ({ name: `${fmt(curve.pressure)} Pa`, type: 'line', data: curve.points, showSymbol: false, smooth: false, clip: true, markPoint: labels[index], lineStyle: { width: p.line_width }, emphasis: { focus: 'series', lineStyle: { width: p.line_width + 1 } } })),
  }, data);
}

function showSpanResults(data) {
  const table = $('#spanResults');
  table.hidden = !isTransom(data.profile);
  const body = table.querySelector('tbody');
  body.replaceChildren();
  if (table.hidden) return;
  for (const curve of data.curves) {
    const [span, pressure, criterion] = curve.points[0];
    const row = body.insertRow();
    for (const value of [fmt(pressure), fmt(Math.floor(span * 100) / 100), data.criteria[criterion]]) row.insertCell().textContent = value;
  }
}

async function generate(event) {
  event?.preventDefault();
  const button = $('#generateGraph'); if (button.disabled) return;
  if ($('#graphPressureInput').value && !addPressure(false)) return;
  if (!pressureItems.length) { pressureError('Adicione pelo menos uma pressão.'); $('#graphPressureInput').focus(); return; }
  if (!selectedProfile) { message('Selecione um perfil do catálogo.', true); return; }
  const current = revision;
  const submitted = payload();
  button.disabled = true; $('#generateGraphTop').disabled = true; message('');
  try {
    const data = await api('generate', 'POST', submitted);
    if (current !== revision || root.hidden) return;
    const horizontal = isTransom(data.profile);
    if (horizontal && (!data.axes || !Array.isArray(data.envelope))) throw new Error('O servidor ainda não possui o modelo de cálculo de travessas.');
    result = data; generatedRevision = current; generatedTitle = submitted.title;
    chart.setOption(chartOptions(data, generatedTitle), true);
    showSpanResults(data);
    memory.set(data);
    $('#graphStatus').textContent = horizontal ? 'Vão máximo por pressão de ensaio' : `${data.curves.length} curvas · ${data.curves[0].points.length} pontos por curva`;
    $('#graphModel').textContent = `${snapshotSource ? 'Versão salva · ' : ''}${data.profile.code} · ${horizontal ? 'Travessa biapoiada · somente vento · ' : ''}${data.criteria.join(' + ')} · E ${fmt(data.profile.melast)} MPa · LRT ${fmt(data.profile.lrt)} MPa`;
    $('#profileChart').setAttribute('aria-label', horizontal ? `${data.profile.code}: pressão de ensaio por largura. Valores na tabela de vãos máximos.` : `${generatedTitle}. ${data.curves.length} curvas de pressão. Larguras de ${(data.axes || data.parameters).x_min} a ${(data.axes || data.parameters).x_max} mm.`);
    for (const id of ['saveGraph', 'copyGraph', 'downloadGraph']) $(`#${id}`).disabled = current !== revision || (id === 'downloadGraph' && exporting);
    if (horizontal && !data.curves.some(({ points }) => points[0][0] >= data.axes.x_min && points[0][0] <= data.axes.x_max)) message('Os vãos máximos estão fora da faixa exibida. Consulte a tabela ou ative a escala automática do vão.');
    const axes = data.axes || data.parameters;
    if (!horizontal && !data.curves.some((curve) => curve.points[0][1] >= axes.y_min && curve.points.at(-1)[1] <= axes.y_max)) message('As curvas estão fora da faixa de altura exibida. Ajuste os limites do eixo.');
    return data;
  } catch (error) { message(error.message, true); }
  finally { button.disabled = false; $('#generateGraphTop').disabled = false; }
}

async function save(copy = false) {
  if (!result || $('#saveGraph').disabled) return;
  const current = revision;
  $('#saveGraph').disabled = true; $('#copyGraph').disabled = true;
  const data = { ...(snapshotSource ? { saved_id: snapshotSource } : { profile_id: $('#graphProfile').value }), title: generatedTitle, parameters: result.parameters, source_hash: result.source_hash };
  try {
    const saved = await api(openedGraph && !copy ? `saved/${openedGraph}` : 'saved', openedGraph && !copy ? 'PUT' : 'POST', data);
    if (current === revision) { openedGraph = saved.id; snapshotSource = saved.id; }
    message(copy ? 'Cópia salva.' : 'Gráfico salvo.');
    await loadSaved();
  } catch (error) { message(error.message, true); }
  finally { $('#saveGraph').disabled = current !== revision; $('#copyGraph').disabled = current !== revision; }
}

async function loadSaved() {
  const list = $('#savedGraphsList'), entries = (await api('saved')).graphs;
  list.replaceChildren();
  if (!entries.length) { const cell = list.insertRow().insertCell(); cell.colSpan = 4; cell.textContent = 'Nenhum gráfico salvo.'; }
  entries.forEach((entry) => {
    const row = list.insertRow(); row.insertCell().textContent = entry.title; row.insertCell().textContent = entry.profile_snapshot.code;
    row.insertCell().textContent = entry.updated_at ? new Date(entry.updated_at).toLocaleString('pt-BR') : '—';
    row.insertCell().append(action('Abrir', 'folder-open', () => openSaved(entry.id)), action('Excluir', 'trash-2', async () => {
      if (!confirm(`Excluir o gráfico ${entry.title}?`)) return;
      await api(`saved/${entry.id}`, 'DELETE');
      if (openedGraph === entry.id) { openedGraph = null; snapshotSource = null; dirty(); }
      await loadSaved(); message('Gráfico excluído.');
    }));
  });
  window.lucide?.createIcons();
}

async function openSaved(id) {
  dirty();
  const current = revision;
  const saved = await api(`saved/${id}`);
  if (current !== revision || root.hidden) return;
  openedGraph = id; snapshotSource = id;
  const select = $('#graphProfile');
  if (![...select.options].some((option) => option.value === saved.profile_id)) select.add(new Option(`${saved.profile_snapshot.code} · salvo`, saved.profile_id));
  select.value = saved.profile_id; preview(saved.profile_snapshot);
  $('#graphTitle').value = saved.title;
  $('#graphForm').elements.y_tick.value = saved.parameters.y_tick ?? 200;
  $('#graphForm').elements.x_tick.value = saved.parameters.x_tick ?? 100;
  for (const key of ['x_min', 'x_max', 'y_min', 'y_max']) {
    const field = $('#graphForm').elements[key];
    field.value = saved.parameters[key] ?? field.defaultValue;
  }
  for (const [name, value] of Object.entries(saved.parameters)) {
    const field = $('#graphForm').elements[name];
    if (field) { if (field.type === 'checkbox') field.checked = value; else field.value = value; }
  }
  const requestedLayout = saved.parameters.layout || 'standard';
  const available = [...$('#graphLayout').options].some((option) => option.value === requestedLayout);
  $('#graphLayout').value = available ? requestedLayout : 'standard';
  updateAxes(); restorePressures(saved.parameters);
  dirty(); tab('generator');
  const generated = await generate();
  if (generated && !available) message('O layout salvo não está liberado para sua conta. O gráfico foi aberto no padrão do site, sem alterar o arquivo salvo.');
  if (generated && saved.model !== generated.model) message('Gráfico recalculado com flecha absoluta de 30 mm. Salve para atualizar a versão gravada; os dados do perfil foram preservados.');
}

function updateEditorAxis() {
  const fields = $('#profileEditor').elements;
  const { j, w } = sectionProperties({ profile_type: fields.profile_type.value });
  const distances = fields.profile_type.value === 'travessa' ? ['xesq', 'xdir'] : ['yinf', 'ysup'];
  for (const key of ['jx', 'wx', 'jy', 'wy', 'yinf', 'ysup', 'xesq', 'xdir']) {
    const field = fields[key];
    field.disabled = ![j.toLowerCase(), w.toLowerCase(), ...distances].includes(key);
    field.closest('label').hidden = field.disabled;
  }
  updateSectionPreview();
}

function updateSectionPreview() {
  clearTimeout(sectionTimer);
  const current = ++sectionRevision;
  const fields = $('#profileEditor').elements;
  const horizontal = fields.profile_type.value === 'travessa';
  const keys = horizontal ? ['jy', 'xesq', 'xdir'] : ['jx', 'yinf', 'ysup'];
  const output = fields[horizontal ? 'wy' : 'wx'], distances = keys.slice(1).map((key) => fields[key]);
  const automatic = distances.some((field) => field.value !== '' || field.validity.badInput);
  if (automatic || output.readOnly) output.value = '';
  output.readOnly = automatic; output.placeholder = automatic ? 'Calculado' : '';
  output.required = !automatic;
  distances.forEach((field) => { field.required = automatic; });
  const status = $('#profileSectionStatus');
  status.hidden = true; status.textContent = '';
  if (!automatic) return;
  if (keys.some((key) => !fields[key].value || !fields[key].validity.valid || fields[key].valueAsNumber <= 0)) {
    status.textContent = 'Informe a inércia e as duas distâncias maiores que zero.';
    status.hidden = false; return;
  }
  const values = Object.fromEntries(keys.map((key) => [key, fields[key].value]));
  values.profile_type = fields.profile_type.value;
  sectionTimer = setTimeout(async () => {
    try {
      const section = await api('section-properties', 'POST', values);
      if (current !== sectionRevision || !$('#profileEditorDialog').open) return;
      output.value = section[horizontal ? 'wy' : 'wx'];
    } catch (error) {
      if (current !== sectionRevision || !$('#profileEditorDialog').open) return;
      status.textContent = error.message; status.hidden = false;
    }
  }, 300);
}

function alloyInfo() {
  const alloy = config.alloys[$('#profileEditor').elements.alloy.value];
  $('#profileAlloyInfo').textContent = alloy ? `E ${fmt(alloy.melast)} MPa · LRT ${fmt(alloy.lrt)} MPa` : '';
}

function imagePreview(value) {
  image = value || ''; $('#profileImagePreview').hidden = !image;
  if (image) $('#profileImagePreview').src = image; else $('#profileImagePreview').removeAttribute('src');
}

async function editProfile(id = null) {
  const current = ++imageRevision;
  const profile = id ? await api(`profiles/${id}`) : null;
  if (current !== imageRevision || root.hidden) return;
  editedProfile = id; $('#profileEditor').reset();
  for (const key of ['wx', 'wy']) $('#profileEditor').elements[key].readOnly = false;
  if (profile) for (const [name, value] of Object.entries(profile)) { if ($('#profileEditor').elements[name]) $('#profileEditor').elements[name].value = value ?? ''; }
  if (profile) $('#profileEditor').elements.description.value = description(profile);
  $('#profileEditorTitle').textContent = id ? 'Editar perfil' : 'Cadastrar perfil';
  $('#profileEditorError').hidden = true; imagePreview(profile?.image); alloyInfo(); updateEditorAxis(); $('#profileEditorDialog').showModal();
}

async function saveProfile(event) {
  event.preventDefault(); const button = $('#saveProfile'); button.disabled = true;
  const data = Object.fromEntries(new FormData($('#profileEditor'))); data.image = image;
  try {
    const profile = await api(editedProfile ? `profiles/${editedProfile}` : 'profiles', editedProfile ? 'PUT' : 'POST', data);
    await loadProfiles(); $('#profileEditorDialog').close();
    if ($('#graphProfile').value === profile.id && !snapshotSource) { preview(profile); dirty(); }
    message('Perfil salvo.');
  } catch (error) { $('#profileEditorError').hidden = false; $('#profileEditorError').textContent = error.message; }
  finally { button.disabled = false; }
}

async function download() {
  if (!result || $('#downloadGraph').disabled) return;
  const data = result, title = generatedTitle;
  const format = $('#graphExportFormat').value, page = $('#graphExportPage').value;
  const source = { ...(snapshotSource ? { saved_id: snapshotSource } : { profile_id: $('#graphProfile').value }), parameters: data.parameters, source_hash: data.source_hash, title };
  exporting = true; $('#downloadGraph').disabled = true; $('#downloadGraph').setAttribute('aria-busy', 'true');
  try {
    const { downloadGraph } = await import('./graph-export.js');
    const authorized = await api('export', 'POST', source);
    await downloadGraph(authorized, { title, format, page, colors: authorized.parameters.colors.length ? authorized.parameters.colors : palette });
  } catch (error) { message(error.message, true); }
  finally { exporting = false; $('#downloadGraph').disabled = generatedRevision !== revision || !result; $('#downloadGraph').removeAttribute('aria-busy'); }
}

export async function initializeGraphs(view) {
  root = view;
  memory = setupMemory($('#graphMemory'), getProfile, (data, query) => api('memory', 'POST', {
    ...(snapshotSource ? { saved_id: snapshotSource } : { profile_id: $('#graphProfile').value }),
    parameters: data.parameters, source_hash: data.source_hash, query,
  }));
  const stylesheet = document.createElement('link'); stylesheet.rel = 'stylesheet'; stylesheet.href = new URL('./graphs.css', import.meta.url);
  const stylesReady = new Promise((resolve, reject) => { stylesheet.onload = resolve; stylesheet.onerror = () => reject(new Error('Não foi possível carregar o estilo.')); }); document.head.append(stylesheet);
  const library = new Promise((resolve, reject) => {
    if (window.echarts) return resolve();
    const script = document.createElement('script'); script.src = 'https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js'; script.onload = resolve; script.onerror = () => reject(new Error('Não foi possível carregar o gráfico.')); document.head.append(script);
  });
  config = await api('config');
  config.profile_types ||= {};
  await Promise.all([stylesReady, library]);
  layoutChoices();
  $('#newProfile').hidden = !config.can_edit_profiles;
  Object.keys(config.alloys).forEach((name) => $('#profileEditor').elements.alloy.add(new Option(name, name)));
  Object.entries(config.profile_types).forEach(([value, label]) => $('#profileEditor').elements.profile_type.add(new Option(label, value)));
  $('#graphStandards').addEventListener('click', () => $('#graphStandardsDialog').showModal());
  $('#closeGraphStandards').addEventListener('click', () => $('#graphStandardsDialog').close());
  $('#graphStandardsDialog').addEventListener('click', (event) => { if (event.target === $('#graphStandardsDialog')) $('#graphStandardsDialog').close(); });
  window.addEventListener('calculator-permissions-changed', () => { navigation(); memory.set(generatedRevision === revision ? result : null); refreshLayouts(); });
  root.querySelectorAll('[data-graph-tab]').forEach((button) => {
    button.addEventListener('click', () => tab(button.dataset.graphTab));
    button.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault(); const tabs = [...root.querySelectorAll('[data-graph-tab]')];
      const next = tabs[(tabs.indexOf(button) + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; next.click(); next.focus();
    });
  });
  $('#graphForm').addEventListener('submit', generate);
  $('#graphForm').elements.auto_span.addEventListener('change', updateAxes);
  $('#graphForm').addEventListener('input', (event) => { if (event.target.id !== 'graphPressureInput') dirty(); });
  $('#graphPressureInput').addEventListener('input', () => pressureError());
  $('#graphPressureInput').addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); addPressure(); } });
  $('#addGraphPressure').addEventListener('click', () => addPressure());
  root.querySelectorAll('[data-pressure-palette]').forEach((button) => button.addEventListener('click', () => {
    pressureColorMode = button.dataset.pressurePalette;
    pressureItems.sort((a, b) => a.pressure - b.pressure);
    updatePressurePalette(true); dirty();
  }));
  $('#graphBaseColor').addEventListener('input', (event) => {
    event.stopPropagation(); pressureBaseColor = event.target.value; updatePressurePalette(true); dirty();
  });
  $('#graphProfile').addEventListener('change', () => chooseProfile($('#graphProfile').value).catch((error) => message(error.message, true)));
  $('#profileSearch').addEventListener('input', renderCatalogue);
  $('#reloadProfiles').addEventListener('click', () => loadProfiles().catch((error) => message(error.message, true)));
  $('#reloadSaved').addEventListener('click', () => loadSaved().catch((error) => message(error.message, true)));
  $('#newProfile').addEventListener('click', () => editProfile().catch((error) => message(error.message, true)));
  $('#closeProfileEditor').addEventListener('click', () => $('#profileEditorDialog').close());
  $('#profileEditorDialog').addEventListener('click', (event) => { if (event.target === $('#profileEditorDialog')) $('#profileEditorDialog').close(); });
  $('#profileEditorDialog').addEventListener('close', () => { imageRevision += 1; sectionRevision += 1; clearTimeout(sectionTimer); });
  $('#profileEditor').addEventListener('submit', saveProfile);
  for (const key of ['jx', 'jy', 'yinf', 'ysup', 'xesq', 'xdir']) {
    $('#profileEditor').elements[key].addEventListener('input', updateSectionPreview);
  }
  $('#profileEditor').elements.alloy.addEventListener('change', alloyInfo);
  $('#profileEditor').elements.profile_type.addEventListener('change', updateEditorAxis);
  $('#removeProfileImage').addEventListener('click', () => { imageRevision += 1; $('#profileImageFile').value = ''; imagePreview(''); });
  $('#profileImageFile').addEventListener('change', async () => {
    const file = $('#profileImageFile').files[0], current = ++imageRevision;
    if (!file) return;
    try {
      if (file.size > 1000000 || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Envie PNG, JPEG ou WebP com até 1 MB.');
      const value = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
      if (current === imageRevision) imagePreview(value);
    } catch (error) { $('#profileEditorError').textContent = error.message; $('#profileEditorError').hidden = false; }
  });
  $('#saveGraph').addEventListener('click', () => save()); $('#copyGraph').addEventListener('click', () => save(true));
  $('#downloadGraph').addEventListener('click', download);
  $('#newGraph').addEventListener('click', () => { $('#graphForm').reset(); selectedProfile = null; yTicks.clear(); openedGraph = null; snapshotSource = null; preview(null); restorePressures(); dirty(); message(''); });
  restorePressures(); await loadProfiles();
  new ResizeObserver(() => { if (chart && $('#profileChart').clientWidth) { chart.resize(); chart.setOption(chartOptions(result, generatedTitle), true); } }).observe($('#profileChart'));
}

export function showGraphs() {
  document.title = 'Gráficos de perfis | Calculadoras';
  if (!chart) { chart = window.echarts.init($('#profileChart'), null, { renderer: 'canvas' }); chart.setOption(chartOptions(null)); }
  requestAnimationFrame(() => chart.resize());
  $('#newProfile').hidden = !getProfile()?.admin;
  navigation();
  layoutChoices();
  renderCatalogue();
}

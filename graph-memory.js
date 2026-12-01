import { isTransom, sectionProperties } from './graph-model.js';

const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });

export function setupMemory(panel, getProfile, fetchPage) {
  const find = (s) => panel.querySelector(s);
  const filter = find('#memoryFilter'), status = find('#memoryStatus');
  const prev = find('#memoryPrev'), next = find('#memoryNext');
  const header = find('thead'), body = find('tbody'), formulas = find('#memoryFormulas');
  let graph = null, request = 0, page = 1;
  const allowed = () => getProfile()?.apps?.graphics && (getProfile().admin || getProfile().graph_memory === true);

  function clear() {
    ++request; header.replaceChildren(); body.replaceChildren(); formulas.replaceChildren();
    status.textContent = ''; find('#memoryPage').textContent = '';
    prev.disabled = next.disabled = true;
  }

  async function load(target = 1) {
    clear();
    if (!graph || !allowed() || !panel.open) return;
    const current = request;
    status.textContent = 'Carregando matriz…';
    const query = isTransom(graph.profile) ? { mode: filter.value } : { pressure: Number(filter.value) };
    try {
      const matrix = await fetchPage(graph, { ...query, page: target });
      if (current !== request || !panel.open || !allowed()) return;
      for (const formula of matrix.formulas) {
        const line = document.createElement('code'); line.textContent = formula; formulas.append(line);
      }
      const fields = header.insertRow();
      matrix.columns.forEach((column) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = column; fields.append(th); });
      for (const values of matrix.rows) {
        const row = body.insertRow();
        for (const value of values) row.insertCell().textContent = typeof value === 'number' ? number.format(value) : value;
      }
      page = matrix.page;
      status.textContent = matrix.total ? matrix.total + (matrix.total === 1 ? ' linha' : ' linhas') : 'Nenhum ponto da curva nesta faixa.';
      find('#memoryPage').textContent = page + ' / ' + matrix.pages;
      prev.disabled = page <= 1; next.disabled = page >= matrix.pages;
    } catch (error) { if (current === request) status.textContent = error.message; }
  }

  panel.addEventListener('toggle', () => panel.open ? load() : clear());
  filter.addEventListener('change', () => load());
  prev.addEventListener('click', () => load(page - 1));
  next.addEventListener('click', () => load(page + 1));

  return { set(data) {
    graph = allowed() ? data : null;
    clear(); panel.open = false; panel.hidden = !graph;
    filter.replaceChildren(); find('#memoryTitle').textContent = ''; find('#memoryInputs').textContent = '';
    if (!graph) return;
    const p = graph.profile, horizontal = isTransom(p), section = sectionProperties(p);
    find('#memoryTitle').textContent = p.code + (horizontal ? ' · Travessa biapoiada' : ' · Perfil vertical biapoiado');
    find('#memoryInputs').textContent = [p.alloy, section.j + ' ' + number.format(section.inertia) + ' mm⁴', section.w + ' ' + number.format(section.modulus) + ' mm³', 'E ' + number.format(p.melast) + ' MPa', 'LRT ' + number.format(p.lrt) + ' MPa'].join(' · ');
    find('#memoryArea').setAttribute('points', horizontal ? '30,40 60,10 90,40 60,70' : '30,5 90,5 90,75 30,75');
    find('#memoryProfile').setAttribute('d', horizontal ? 'M30 40H90' : 'M60 5V75');
    find('#memoryFilterLabel').textContent = horizontal ? 'Matriz' : 'Pressão de ensaio';
    if (horizontal) filter.append(new Option('Largura máxima por pressão', 'pressures'), new Option('Pressão limite por largura', 'widths'));
    else for (const pressure of graph.parameters.pressures) filter.add(new Option(number.format(pressure) + ' Pa', String(pressure)));
  } };
}

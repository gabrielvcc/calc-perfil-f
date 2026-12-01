import { finishChart, sectionProperties } from './graph-model.js';
import { pressureLabels, badgeTextOffset } from './graph-labels.js';

export function technicalChartGrid({ width, legend = true, report = false }) {
  const mobile = !report && width < 550;
  return { left: report ? 92 : mobile ? 70 : 90, right: legend ? (report ? 75 : mobile ? 70 : 110) : 20, top: report ? 22 : 100, bottom: report ? 32 : 55 };
}

export function technicalChartOptions(data, { width, height, colors, fontFamily = 'Poppins, sans-serif', report = false }) {
  const p = data.parameters, style = data.layout, mobile = !report && width < 550;
  const grid = technicalChartGrid({ width, legend: p.legend, report });
  const fontSize = report ? 8 : mobile ? 8 : 10;
  const plotWidth = width - grid.left - grid.right;
  const plotHeight = height - grid.top - grid.bottom;
  const labels = pressureLabels(data, { width: width - grid.left - grid.right, height: plotHeight, fontSize: report ? 7 : 8, fontFamily, codes: p.legend, colors });
  const number = (value) => Number(value).toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 2 });
  const tickCount = (p.x_max - p.x_min) / p.x_tick;
  const stride = Math.max(1, Math.ceil((Math.max(number(p.x_min).length, number(p.x_max).length) * fontSize * 0.65 + 8) * tickCount / plotWidth));
  const xNumber = (value) => {
    if (value === p.x_min || value === p.x_max) return number(value);
    const index = Math.round((value - p.x_min) / p.x_tick);
    return index % stride === 0 && tickCount - index >= stride ? number(value) : '';
  };
  const names = data.curves.map((curve) => `${number(curve.pressure)} Pa`);
  const row = Math.min(report ? 16 : 21, (plotHeight - 25) / data.curves.length);
  const legendFont = Math.min(fontSize, row - 4);
  const rich = { value: { fontSize: legendFont, color: style.axis_color, padding: [0, 0, 0, 4] } };
  data.curves.forEach((curve, i) => {
    const diameter = legendFont + 2, offset = badgeTextOffset(String.fromCharCode(65 + i), legendFont - 1, fontFamily);
    rich[`code${i}`] = { color: '#ffffff', fontWeight: 'bold', backgroundColor: colors[i % colors.length], width: diameter, height: diameter - 2 * offset, lineHeight: diameter, padding: [2 * offset, 0, 0, 0], borderRadius: diameter / 2, align: 'center', verticalAlign: 'middle', fontSize: legendFont - 1 };
  });
  const { j, w, inertia, modulus } = sectionProperties(data.profile);
  return finishChart({
    animation: false, backgroundColor: report ? 'transparent' : '#ffffff', color: colors,
    textStyle: { fontFamily, color: style.axis_color },
    title: report ? undefined : { text: data.profile.code, subtext: `Liga ${data.profile.alloy} \u00b7 ${w} ${number(modulus)} mm\u00b3 \u00b7 ${j} ${number(inertia)} mm\u2074`, left: 'center', top: 16, textStyle: { fontSize: mobile ? 13 : 17, width: width - 24, overflow: 'truncate' }, subtextStyle: { fontSize: mobile ? 8 : 10, width: width - 24, overflow: 'break' } },
    grid,
    graphic: p.legend ? [{ type: 'text', left: width - grid.right + 10, top: Math.max(0, grid.top - 15), silent: true, style: { text: style.legend_title, fill: style.axis_color, fontSize, fontFamily } }] : [],
    legend: { show: p.legend, type: 'plain', orient: 'vertical', left: width - grid.right + 9, top: grid.top + 4, padding: 0, itemWidth: 0, itemHeight: 0, icon: 'none', itemGap: Math.max(2, row - legendFont - 2), textStyle: { fontFamily, rich }, formatter: (name) => { const index = names.indexOf(name); return `{code${index}|${String.fromCharCode(65 + index)}}{value|${number(data.curves[index].pressure)}}`; } },
    tooltip: report ? { show: false } : { trigger: 'axis', renderMode: 'richText', axisPointer: { type: 'cross', label: { precision: 0 } }, formatter: (items) => items.map((item) => `${item.seriesName}: ${number(item.value[1])} mm \u00b7 ${data.criteria[item.value[2]]}`).join('\n') },
    xAxis: { type: 'value', name: style.x_label, nameLocation: 'middle', nameGap: report ? 22 : 32, nameTextStyle: { fontSize: report ? 9 : mobile ? 8 : 11 }, min: p.x_min, max: p.x_max, interval: p.x_tick, axisLabel: { fontSize, hideOverlap: true, padding: [0, 3], formatter: xNumber }, splitLine: { show: p.grid, lineStyle: { color: style.grid_color, width: 0.7 } }, axisLine: { show: true, lineStyle: { color: style.grid_color, width: 0.7 } }, axisTick: { show: false } },
    yAxis: { type: 'value', name: style.y_label, nameLocation: 'middle', nameGap: report ? 49 : mobile ? 47 : 57, nameTextStyle: { fontSize: report ? 9 : mobile ? 8 : 11 }, min: p.y_min, max: p.y_max, interval: p.y_tick, axisLabel: { fontSize, hideOverlap: true, formatter: number }, splitLine: { show: p.grid, lineStyle: { color: style.grid_color, width: 0.7 } }, axisLine: { show: true, lineStyle: { color: style.grid_color, width: 0.7 } }, axisTick: { show: false } },
    series: data.curves.map((curve, i) => ({ name: names[i], type: 'line', data: curve.points, showSymbol: false, smooth: false, clip: true, silent: report, markPoint: labels[i], lineStyle: { width: p.line_width * (report ? 0.75 : 1) } })),
  }, data, report);
}

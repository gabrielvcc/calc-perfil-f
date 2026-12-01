export const isTransom = (profile) => profile?.profile_type === 'travessa';

export function sectionProperties(profile) {
  const axis = isTransom(profile) ? 'y' : 'x';
  return { j: `J${axis}`, w: `W${axis}`, inertia: profile?.[`j${axis}`], modulus: profile?.[`w${axis}`] };
}

// Only the renderer needs resolved axes. Save the original settings (including automatic scale).
export function plotData(data) {
  return data?.axes ? { ...data, parameters: { ...data.parameters, ...data.axes } } : data;
}

export function finishChart(options, data, report = false) {
  if (!isTransom(data?.profile)) return options;
  const p = data.parameters;
  const fmt = (value) => value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  options.xAxis.name = data.layout.x_label;
  options.yAxis.name = data.layout.y_label;
  if (data.layout.kind !== 'technical') Object.assign(options.legend, { icon: 'circle', itemWidth: report ? 6 : 8, itemHeight: report ? 6 : 8 });
  options.legend.data = options.series.map((series) => series.name);
  for (const series of options.series) {
    const [span] = series.data[0];
    series.type = 'scatter';
    series.symbol = 'circle';
    series.symbolSize = report ? 6 : 9;
    if (span < p.x_min || span > p.x_max) { series.data = []; delete series.markPoint; }
    series.z = 4;
  }
  options.series.push({
    name: 'Pressão limite', type: 'line', data: data.envelope, showSymbol: false, smooth: false, clip: true, silent: report,
    lineStyle: { color: '#405463', width: p.line_width * (report ? 0.75 : 1) }, itemStyle: { color: '#405463' },
  });
  if (!report) options.tooltip = {
    trigger: 'axis', renderMode: 'richText', confine: true, axisPointer: { type: 'cross' },
    formatter(items) {
      const item = items.find((entry) => entry.seriesType === 'scatter') || items[0];
      if (!item) return '';
      const [span, pressure, criterion] = item.value;
      return `${fmt(pressure)} Pa · ${fmt(span)} mm\n${data.criteria[criterion]}`;
    },
  };
  return options;
}

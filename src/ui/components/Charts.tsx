import { useState } from 'react';

export interface Series {
  id: string;
  name: string;
  color: string;
  values: number[];
}

function niceTicks(min: number, max: number): number[] {
  if (min === max) {
    min -= Math.abs(min) * 0.05 || 1;
    max += Math.abs(max) * 0.05 || 1;
  }
  const raw = (max - min) / 4;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let t = Math.floor(min / step) * step; t < max + step * 0.999; t += step) ticks.push(t);
  return ticks;
}

export function LineChart(props: {
  title: string;
  series: Series[];
  labels: string[];
  format: (value: number) => string;
  height?: number;
}) {
  const { series, labels, format, height = 220 } = props;
  const [hover, setHover] = useState<number | null>(null);
  const width = 720;
  const pad = { left: 86, right: 12, top: 10, bottom: 24 };
  const values = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const count = labels.length;
  const x = (i: number) =>
    pad.left + (count > 1 ? (i / (count - 1)) * (width - pad.left - pad.right) : (width - pad.left - pad.right) / 2);
  const y = (v: number) => pad.top + (1 - (v - low) / (high - low || 1)) * (height - pad.top - pad.bottom);
  const every = Math.ceil(count / 13);

  return (
    <figure className="chart">
      <figcaption>{props.title}</figcaption>
      {series.length > 1 && (
        <div className="legend">
          {series.map((s) => (
            <span key={s.id}>
              <i style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <div className="chart-area">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={props.title}
          onPointerLeave={() => setHover(null)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - box.left) / box.width) * width;
            const i = Math.round(((px - pad.left) / (width - pad.left - pad.right)) * (count - 1));
            setHover(Math.min(count - 1, Math.max(0, i)));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" className="axis">
                {format(t)}
              </text>
            </g>
          ))}
          {labels.map((label, i) =>
            i % every === 0 ? (
              <text key={label} x={x(i)} y={height - 6} textAnchor="middle" className="axis">
                {label}
              </text>
            ) : null,
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={height - pad.bottom} className="crosshair" />}
          {series.map((s) => (
            <g key={s.id}>
              <polyline
                fill="none"
                stroke={s.color}
                strokeWidth={s.id === 'player' ? 3 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
                points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}
              />
              {(hover !== null || count === 1) && s.values[hover ?? 0] !== undefined && (
                <circle cx={x(hover ?? 0)} cy={y(s.values[hover ?? 0])} r={4} fill={s.color} className="dot" />
              )}
            </g>
          ))}
        </svg>
        {hover !== null && (
          <div className="tooltip" style={x(hover) > width / 2 ? { left: '14%' } : { right: '2%' }}>
            <strong>{labels[hover]}</strong>
            {series.map((s) => (
              <div key={s.id}>
                <i style={{ background: s.color }} />
                <span>{s.name}</span>
                <b>{s.values[hover] === undefined ? '—' : format(s.values[hover])}</b>
              </div>
            ))}
          </div>
        )}
      </div>
      <details>
        <summary>Pokaż dane w tabeli</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Seria</th>
                {labels.map((l) => (
                  <th key={l}>{l}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td>
                  {s.values.map((v, i) => (
                    <td key={i} className="num">
                      {format(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const points = values
    .map((v, i) => {
      const x = values.length > 1 ? (i / (values.length - 1)) * 88 + 2 : 45;
      const y = high === low ? 12 : 22 - ((v - low) / (high - low)) * 20;
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <svg className="sparkline" viewBox="0 0 92 24" aria-hidden="true">
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" points={points} />
    </svg>
  );
}

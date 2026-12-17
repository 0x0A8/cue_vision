import { Line, LineChart, ResponsiveContainer, YAxis } from 'recharts';

/** Tiny trend line for stat cards. Values are plotted in order; the domain is padded. */
export function Sparkline({
  values,
  color = 'var(--cyan)',
}: {
  values: readonly number[];
  color?: string;
}) {
  if (values.length < 2) return <div style={{ height: 36 }} />;
  const data = values.map((v, i) => ({ i, v }));
  return (
    <div style={{ height: 36 }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 2, bottom: 2, left: 2 }}>
          <YAxis hide domain={['dataMin - 0.05', 'dataMax + 0.05']} />
          <Line
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

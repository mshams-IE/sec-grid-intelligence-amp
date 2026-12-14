import { useMemo } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { IDX, telemetrySeries } from '../../domain/network'
import { formatTime } from '../../domain/time'
import { useT } from '../../app/i18n'
import { useApp } from '../../app/store'

const COLORS = ['#0066CC', '#1FBC8E', '#8A94A6']

export function TelemetryCharts({ substationId }: { substationId: string }) {
  const { t, locale } = useT()
  const clockMs = useApp((s) => s.clockMs)
  const ss = IDX.substation.get(substationId)!
  const txIds = ss.transformerIds
  const rows = useMemo(() => {
    const series = txIds.map((id) => telemetrySeries(id))
    const from = clockMs - 4.5 * 3600_000
    return series[0]
      .map((pt, i) => {
        const row: Record<string, number> = { t: pt.atMs, ambient: pt.ambientC }
        txIds.forEach((id, k) => {
          row[`${id}:load`] = series[k][i].loadPct
          row[`${id}:oil`] = series[k][i].topOilC
        })
        return row
      })
      .filter((r) => r.t >= from && r.t <= clockMs)
  }, [txIds, clockMs])
  const tx0 = IDX.transformer.get(txIds[0])!
  const tick = (v: number) => formatTime(v, locale, false)
  const short = (id: string) => id.split('-').slice(-1)[0]
  const common = {
    data: rows,
    margin: { top: 8, right: 12, bottom: 0, left: -12 },
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2" dir="ltr" data-testid="telemetry">
      <div>
        <div className="mb-1 text-[0.82rem] font-semibold text-muted" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
          {locale === 'ar' ? 'التحميل (% من القدرة الاسمية)' : 'Loading (% of nameplate MVA)'}
        </div>
        <div className="h-56">
          <ResponsiveContainer>
            <LineChart {...common}>
              <CartesianGrid stroke="#EEF1F6" vertical={false} />
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={{ fontSize: 11, fill: '#5B6B8C' }} minTickGap={40} />
              <YAxis domain={[0, 110]} tick={{ fontSize: 11, fill: '#5B6B8C' }} unit="%" />
              <Tooltip labelFormatter={(v) => formatTime(Number(v), locale)} formatter={(v) => `${Number(v).toFixed(1)}%`} />
              <ReferenceLine y={tx0.policyLimitFraction * 100} stroke="#E08A00" strokeDasharray="5 4" label={{ value: t('policyLimit'), position: 'insideTopLeft', fontSize: 10, fill: '#9A6200' }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {txIds.map((id, k) => (
                <Line key={id} dataKey={`${id}:load`} name={`TX-${short(id)}`} stroke={COLORS[k]} strokeWidth={2.2} dot={false} isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div>
        <div className="mb-1 text-[0.82rem] font-semibold text-muted" dir={locale === 'ar' ? 'rtl' : 'ltr'}>
          {locale === 'ar' ? 'حرارة الزيت العلوي (°م)' : 'Top-oil temperature (°C)'}
        </div>
        <div className="h-56">
          <ResponsiveContainer>
            <LineChart {...common}>
              <CartesianGrid stroke="#EEF1F6" vertical={false} />
              <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={{ fontSize: 11, fill: '#5B6B8C' }} minTickGap={40} />
              <YAxis domain={[30, 115]} tick={{ fontSize: 11, fill: '#5B6B8C' }} unit="°" />
              <Tooltip labelFormatter={(v) => formatTime(Number(v), locale)} formatter={(v) => `${Number(v).toFixed(1)} °C`} />
              <ReferenceLine y={tx0.topOilAlarmC} stroke="#E08A00" strokeDasharray="5 4" label={{ value: locale === 'ar' ? 'إنذار' : 'Alarm', position: 'insideTopLeft', fontSize: 10, fill: '#9A6200' }} />
              <ReferenceLine y={tx0.topOilTripC} stroke="#D92D20" strokeDasharray="5 4" label={{ value: locale === 'ar' ? 'فصل' : 'Trip', position: 'insideTopLeft', fontSize: 10, fill: '#D92D20' }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {txIds.map((id, k) => (
                <Line key={id} dataKey={`${id}:oil`} name={`TX-${short(id)}`} stroke={COLORS[k]} strokeWidth={2.2} dot={false} isAnimationActive={false} />
              ))}
              <Line dataKey="ambient" name={locale === 'ar' ? 'المحيط' : 'Ambient'} stroke="#C9D3E3" strokeWidth={1.5} strokeDasharray="3 3" dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  )
}

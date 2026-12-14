import { escapeHtml } from './security';

export interface BadgeOptions {
  label: string;
  value: string;
  color: string;
}

export function renderStatusBadgeSvg(opts: BadgeOptions): string {
  const label = escapeHtml(opts.label);
  const value = escapeHtml(opts.value);

  // Approximate character width for clean Verdana/DejaVu Sans 11px shields layout
  const labelWidth = Math.max(46, Math.round(opts.label.length * 6.8 + 16));
  const valueWidth = Math.max(54, Math.round(opts.value.length * 6.8 + 18));
  const totalWidth = labelWidth + valueWidth;
  const labelCenter = Math.round(labelWidth / 2);
  const valueCenter = Math.round(labelWidth + valueWidth / 2);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="20" role="img" aria-label="${label}: ${value}">
  <title>${label}: ${value}</title>
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r">
    <rect width="${totalWidth}" height="20" rx="4" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#r)">
    <rect width="${labelWidth}" height="20" fill="#1e293b"/>
    <rect x="${labelWidth}" width="${valueWidth}" height="20" fill="${opts.color}"/>
    <rect width="${totalWidth}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text x="${labelCenter}" y="14.5" fill="#010101" fill-opacity=".3">${label}</text>
    <text x="${labelCenter}" y="13.5">${label}</text>
    <text x="${valueCenter}" y="14.5" fill="#010101" fill-opacity=".3">${value}</text>
    <text x="${valueCenter}" y="13.5">${value}</text>
  </g>
</svg>`;
}

export function buildMonitorBadgeSvg(
  status: 'up' | 'down' | 'paused' | 'pending' | 'unknown',
  uptime30d: number | null,
  customLabel?: string
): string {
  const label = customLabel || 'uptime';
  if (status === 'up') {
    const val = uptime30d !== null ? `up | ${uptime30d.toFixed(2)}%` : 'up';
    return renderStatusBadgeSvg({ label, value: val, color: '#10b981' });
  }
  if (status === 'down') {
    return renderStatusBadgeSvg({ label, value: 'down', color: '#ef4444' });
  }
  if (status === 'paused') {
    return renderStatusBadgeSvg({ label, value: 'paused', color: '#64748b' });
  }
  if (status === 'pending') {
    return renderStatusBadgeSvg({ label, value: 'checking', color: '#f59e0b' });
  }
  return renderStatusBadgeSvg({ label, value: 'not found', color: '#64748b' });
}

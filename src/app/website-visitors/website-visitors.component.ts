import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';

interface DayRow { date: string; visitors: number; pageLoads: number; }
interface Named { name: string; count: number; }
interface FunnelStep { step: string; visitors: number; }

export interface VisitorsReport {
  period: string;
  from: string;
  to: string;
  site: string;
  visitors: number;
  pageLoads: number;
  avgVisitorsPerDay: number;
  bestDay: DayRow | null;
  daily: DayRow[];
  funnel: FunnelStep[];
  sources: Named[];
  landing: Named[];
  devices: Named[];
  botsLeftOut: number;
  spamLeftOut: number;
  note?: string;
  generatedAt: string;
}

interface Bar { x: number; y: number; w: number; h: number; path: string; row: DayRow; hitX: number; hitW: number; label?: string; }

/** Website (srisafabrics.com) visitors from its server logs: GET /api/ecom-visitors. */
@Component({
  selector: 'app-website-visitors',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './website-visitors.component.html',
  styleUrl: './website-visitors.component.css'
})
export class WebsiteVisitorsComponent implements OnInit {
  report: VisitorsReport | null = null;
  loading = false;
  error = '';
  showTable = false;

  /** Selected period: 'd7' | 'd30' | 'this' | 'last' */
  period = 'd30';
  readonly periods = [
    { key: 'd7', label: 'Last 7 days' },
    { key: 'd30', label: 'Last 30 days' },
    { key: 'this', label: 'This month' },
    { key: 'last', label: 'Last month' }
  ];

  // Chart geometry (SVG user units)
  readonly W = 760; readonly H = 240; readonly L = 36; readonly B = 28; readonly T = 12;
  bars: Bar[] = [];
  ticks: { y: number; v: number }[] = [];
  tip: { text: string; x: number; y: number } | null = null;

  constructor(private http: HttpClient) {}

  ngOnInit(): void { this.load(); }

  load(refresh = false): void {
    const params: Record<string, string> = {};
    const now = new Date();
    const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (this.period === 'd7') params['days'] = '7';
    else if (this.period === 'd30') params['days'] = '30';
    else if (this.period === 'this') params['month'] = ym(now);
    else params['month'] = ym(new Date(now.getFullYear(), now.getMonth() - 1, 1));
    if (refresh) params['refresh'] = 'true';
    this.loading = true;
    this.error = '';
    this.http.get<VisitorsReport>('/api/ecom-visitors', { params }).subscribe({
      next: r => { this.report = r; this.loading = false; this.buildChart(r.daily); },
      error: err => { this.loading = false; this.report = null; this.error = err?.error?.error || 'Could not load the visitors report'; }
    });
  }

  choose(key: string): void {
    if (this.period === key) return;
    this.period = key;
    this.load();
  }

  private buildChart(rows: DayRow[]): void {
    const n = rows.length;
    const vmax = Math.max(1, ...rows.map(r => r.visitors));
    const step = vmax <= 25 ? 5 : vmax <= 60 ? 10 : vmax <= 150 ? 20 : 50;
    const ymax = Math.ceil(vmax / step) * step;
    const plotH = this.H - this.B - this.T;
    const band = (this.W - this.L - 8) / Math.max(n, 1);
    const bw = Math.min(24, band * 0.7);
    const every = n <= 10 ? 1 : n <= 31 ? 3 : 7;
    this.ticks = [];
    for (let v = 0; v <= ymax; v += step) this.ticks.push({ v, y: this.T + plotH - plotH * v / ymax });
    this.bars = rows.map((row, i) => {
      const cx = this.L + band * i + band / 2;
      const h = plotH * row.visitors / ymax;
      const y = this.T + plotH - h;
      const x = cx - bw / 2;
      const r = Math.min(4, h);
      const base = this.T + plotH;
      // 4px rounded top, square at the baseline
      const path = h <= 0 ? '' : `M${x},${base} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${base} Z`;
      return { x, y, w: bw, h, path, row, hitX: cx - band / 2, hitW: band,
        label: (i % every === 0 || i === n - 1) ? this.short(row.date) : undefined };
    });
  }

  get baseY(): number { return this.H - this.B; }

  showTip(b: Bar, ev: MouseEvent | FocusEvent): void {
    const v = b.row.visitors, p = b.row.pageLoads;
    const text = `${this.long(b.row.date)}: ${v} visitor${v === 1 ? '' : 's'}, ${p} page load${p === 1 ? '' : 's'}`;
    let x: number, y: number;
    if (ev instanceof MouseEvent) { x = ev.clientX; y = ev.clientY; }
    else { const r = (ev.target as Element).getBoundingClientRect(); x = r.left + r.width / 2; y = r.top + 24; }
    this.tip = { text, x, y };
  }

  hideTip(): void { this.tip = null; }

  pct(n: number, total: number, digits = 0): string {
    if (!total) return '0%';
    const p = 100 * n / total;
    if (p > 0 && p < (digits ? 0.1 : 1)) return '<1%';
    return p.toFixed(digits) + '%';
  }

  width(n: number, total: number): number { return total ? Math.min(100, 100 * n / total) : 0; }

  total(list: Named[]): number { return list.reduce((s, x) => s + x.count, 0); }

  short(date: string): string {
    return new Date(date + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  }

  long(date: string): string {
    return new Date(date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
  }

  get dailyDesc(): DayRow[] { return this.report ? [...this.report.daily].reverse() : []; }

  /** Share of visitors who added to cart, the number worth watching. */
  get cartRate(): string {
    const r = this.report;
    if (!r) return '';
    const cart = r.funnel.find(f => f.step === 'Added to cart')?.visitors ?? 0;
    return this.pct(cart, r.visitors, 1);
  }
}

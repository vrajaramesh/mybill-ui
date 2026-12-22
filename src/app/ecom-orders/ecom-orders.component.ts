import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders } from '@angular/common/http';

export interface EcomOrder {
  order_id: number;
  amount: number;
  status: string;
  admin_notes: string | null;
  delivery_name: string;
  delivery_phone: string;
  delivery_email: string;
  delivery_address: string;
  delivery_city: string;
  delivery_pincode: string;
  notes: string | null;
  created_at: string;
  paid_at: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  delivery_method: 'COURIER' | 'PICKUP' | null;
  items_total: number | null;
  delivery_charge: number | null;
  ship_weight_grams: number | null;
  courier: string | null;
  awb: string | null;
  courier_status: string | null;
  courier_location: string | null;
  courier_status_at: string | null;
  expected_delivery: string | null;
  courier_cost: number | null;
  shipped_at: string | null;
  delivered_at: string | null;
  tracking_url: string | null;
  items: EcomOrderItem[];
}

/** What Delhivery would be booked with (GET /api/ecom-orders/{id}/courier/plan). */
export interface CourierPlan {
  enabled: boolean;
  contentsGrams: number;
  cover: string;
  covers: string[];
  parcelGrams: number;
  chargeableGrams: number;
  estimatedCost: number | null;
  chargedToCustomer: number | null;
}

export interface EcomOrderItem {
  id: number;
  product_id: number;
  product_name: string;
  unit: string;
  size: string | null;
  quantity: number;
  unit_price: number;
  total_price: number;
}

type StatusFilter = 'ALL' | 'PAID' | 'PROCESSING' | 'READY' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';

@Component({
  selector: 'app-ecom-orders',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './ecom-orders.component.html',
  styleUrl: './ecom-orders.component.css'
})
export class EcomOrdersComponent implements OnInit {
  orders: EcomOrder[] = [];
  loading = false;
  statusFilter: StatusFilter = 'ALL';
  searchQuery = '';

  expandedOrderId: number | null = null;
  updatingOrderId: number | null = null;
  editingNotes: { [orderId: number]: string } = {};

  // Delhivery (courier orders)
  plans: { [orderId: number]: CourierPlan } = {};
  weightInput: { [orderId: number]: number | null } = {};
  coverInput: { [orderId: number]: string } = {};
  courierBusy: number | null = null;
  courierError: { [orderId: number]: string } = {};

  readonly statuses: StatusFilter[] = ['ALL', 'PAID', 'PROCESSING', 'READY', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
  readonly nextStatus: { [s: string]: string } = {
    'PAID':       'PROCESSING',
    'PROCESSING': 'READY',
    'READY':      'SHIPPED',
    'SHIPPED':    'DELIVERED'
  };
  readonly statusLabel: { [s: string]: string } = {
    'PAID':       'New Order',
    'PROCESSING': 'Processing',
    'READY':      'Ready',
    'SHIPPED':    'Shipped',
    'DELIVERED':  'Delivered',
    'CANCELLED':  'Cancelled'
  };
  readonly statusColor: { [s: string]: string } = {
    'PAID':       '#f59e0b',
    'PROCESSING': '#3b82f6',
    'READY':      '#8b5cf6',
    'SHIPPED':    '#06b6d4',
    'DELIVERED':  '#10b981',
    'CANCELLED':  '#ef4444'
  };

  constructor(private http: HttpClient) {}

  ngOnInit() { this.load(); }

  private headers(): HttpHeaders {
    const token = localStorage.getItem('mybill_token');
    return token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : new HttpHeaders();
  }

  load() {
    this.loading = true;
    const params: any = {};
    if (this.statusFilter !== 'ALL') params['status'] = this.statusFilter;
    if (this.searchQuery.trim()) params['search'] = this.searchQuery.trim();

    this.http.get<EcomOrder[]>('/api/ecom-orders', { headers: this.headers(), params }).subscribe({
      next: orders => { this.orders = orders; this.loading = false; },
      error: () => { this.loading = false; }
    });
  }

  setFilter(s: StatusFilter) {
    this.statusFilter = s;
    this.load();
  }

  toggleExpand(orderId: number) {
    this.expandedOrderId = this.expandedOrderId === orderId ? null : orderId;
    const order = this.orders.find(o => o.order_id === orderId);
    if (this.expandedOrderId === orderId && order && this.canBook(order) && !this.plans[orderId]) this.loadPlan(order);
  }

  // ── Delhivery ───────────────────────────────────────────────────────────

  isCourier(o: EcomOrder): boolean { return o.delivery_method === 'COURIER'; }
  isPickup(o: EcomOrder): boolean { return o.delivery_method === 'PICKUP'; }

  /** Paid courier order not shipped yet. */
  canBook(o: EcomOrder): boolean {
    return this.isCourier(o) && !o.awb && ['PAID', 'PROCESSING', 'READY'].includes(o.status);
  }

  /** The next-status button; courier orders are shipped with "Book Delhivery", pickup orders end with "Collected". */
  nextLabel(o: EcomOrder): string | null {
    const next = this.nextStatus[o.status];
    if (!next) return null;
    if (next === 'SHIPPED' && this.isCourier(o)) return null;
    if (o.status === 'READY' && this.isPickup(o)) return 'Collected by customer';
    if (o.status === 'SHIPPED' && this.isCourier(o) && o.awb) return null;   // Delhivery marks it delivered
    return 'Mark as ' + next.charAt(0) + next.slice(1).toLowerCase();
  }

  label(o: EcomOrder): string {
    if (o.status === 'READY' && this.isPickup(o)) return 'Ready for pickup';
    if (o.status === 'DELIVERED' && this.isPickup(o)) return 'Collected';
    return this.statusLabel[o.status] || o.status;
  }

  loadPlan(o: EcomOrder) {
    const params: any = {};
    const w = this.weightInput[o.order_id];
    if (w) params['weight'] = w;
    if (this.coverInput[o.order_id]) params['cover'] = this.coverInput[o.order_id];
    this.courierError[o.order_id] = '';
    this.http.get<CourierPlan>(`/api/ecom-orders/${o.order_id}/courier/plan`, { headers: this.headers(), params }).subscribe({
      next: p => { this.plans[o.order_id] = p; if (!this.coverInput[o.order_id]) this.coverInput[o.order_id] = p.cover; },
      error: err => { this.courierError[o.order_id] = err?.error?.error || 'Could not get the Delhivery estimate'; }
    });
  }

  book(o: EcomOrder) {
    const plan = this.plans[o.order_id];
    if (!confirm(`Book Delhivery for order #${o.order_id}?\n\nParcel ≈ ${plan?.parcelGrams ?? '?'} g (${this.coverInput[o.order_id] || plan?.cover || 'auto'} cover) to ${o.delivery_pincode}.\nThe customer gets the tracking number on WhatsApp.`)) return;
    this.courierBusy = o.order_id;
    this.courierError[o.order_id] = '';
    this.http.post(`/api/ecom-orders/${o.order_id}/courier/book`,
      { weightGrams: this.weightInput[o.order_id] || null, cover: this.coverInput[o.order_id] || null },
      { headers: this.headers() }).subscribe({
      next: () => { this.courierBusy = null; delete this.plans[o.order_id]; this.load(); },
      error: err => { this.courierBusy = null; this.courierError[o.order_id] = err?.error?.error || 'Booking failed'; }
    });
  }

  printLabel(o: EcomOrder) {
    this.courierBusy = o.order_id;
    this.courierError[o.order_id] = '';
    this.http.get<{ url: string }>(`/api/ecom-orders/${o.order_id}/courier/label`, { headers: this.headers() }).subscribe({
      next: r => { this.courierBusy = null; window.open(r.url, '_blank'); },
      error: err => { this.courierBusy = null; this.courierError[o.order_id] = err?.error?.error || 'Label not available'; }
    });
  }

  cancelShipment(o: EcomOrder) {
    if (!confirm(`Cancel the Delhivery shipment ${o.awb} for order #${o.order_id}?\nOnly possible before Delhivery picks it up. The order goes back to Ready.`)) return;
    this.courierBusy = o.order_id;
    this.courierError[o.order_id] = '';
    this.http.post(`/api/ecom-orders/${o.order_id}/courier/cancel`, {}, { headers: this.headers() }).subscribe({
      next: () => { this.courierBusy = null; this.load(); },
      error: err => { this.courierBusy = null; this.courierError[o.order_id] = err?.error?.error || 'Could not cancel'; }
    });
  }

  advanceStatus(order: EcomOrder) {
    const next = this.nextStatus[order.status];
    if (!next) return;
    this.updateStatus(order, next);
  }

  cancelOrder(order: EcomOrder) {
    if (!confirm(`Cancel order #${order.order_id}?`)) return;
    this.updateStatus(order, 'CANCELLED');
  }

  updateStatus(order: EcomOrder, newStatus: string) {
    this.updatingOrderId = order.order_id;
    const body: any = { status: newStatus };
    const notes = this.editingNotes[order.order_id];
    if (notes !== undefined) body.adminNotes = notes;

    this.http.put(`/api/ecom-orders/${order.order_id}/status`, body,
      { headers: this.headers() }).subscribe({
      next: () => {
        order.status = newStatus;
        this.updatingOrderId = null;
        this.load();
      },
      error: () => { this.updatingOrderId = null; }
    });
  }

  saveNotes(order: EcomOrder) {
    const notes = this.editingNotes[order.order_id];
    if (notes === undefined) return;
    this.http.put(`/api/ecom-orders/${order.order_id}/status`,
      { status: order.status, adminNotes: notes },
      { headers: this.headers() }).subscribe({
      next: () => { order.admin_notes = notes; delete this.editingNotes[order.order_id]; },
      error: () => {}
    });
  }

  get filteredOrders(): EcomOrder[] {
    if (!this.searchQuery.trim()) return this.orders;
    const q = this.searchQuery.toLowerCase();
    return this.orders.filter(o =>
      (o.delivery_name || '').toLowerCase().includes(q) ||
      (o.delivery_phone || '').toLowerCase().includes(q) ||
      (o.customer_name || '').toLowerCase().includes(q)
    );
  }
}

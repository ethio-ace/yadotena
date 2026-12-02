import { useState, useMemo, useEffect } from "react";
import { OrderControls } from "@/components/OrderControls";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Order, MenuItem, AddonItem } from "@/types";
import { formatETB } from "@/lib/currency";
import { addonNames, groupItemsByRound, roundStatus, roundTotal, roundCount, hasItemStatuses, statusChipClass, statusLabel } from "@/lib/kitchen";
import { formatTableRef, useTableLabels } from "@/hooks/useTableLabels";
import { X, CreditCard, CheckCircle2, Receipt, Eye, ExternalLink, Image as ImageIcon, RotateCcw } from "lucide-react";
import { OrderProgressStepper } from "@/components/dashboard/OrderProgressStepper";
import { DeliveryInfo } from "@/components/waiter/DeliveryInfo";
import { orderTicketNumber } from "@/lib/kitchen";

interface OrderDetailsModalProps {
  order: Order | null;
  isOpen: boolean;
  onClose: () => void;
  menu?: MenuItem[];
  onSettle?: (order: Order) => void;
  onAcceptOrder?: (order: Order) => void;
  onRejectOrder?: (order: Order) => void;
}

export function OrderDetailsModal({
  order: orderProp,
  isOpen,
  onClose,
  menu = [],
  onSettle,
  onAcceptOrder,
  onRejectOrder,
}: OrderDetailsModalProps) {
  const [selectedReceipt, setSelectedReceipt] = useState<string | null>(null);
  // Result of a void/refund/cancel/move made here; the parent's copy may be a stale snapshot.
  // Keyed by the ticket that was open, so a move that merges into another
  // ticket still shows the merged result.
  const [updated, setUpdated] = useState<{ from: string; order: Order } | null>(null);
  const order = updated && orderProp && updated.from === orderProp.id ? updated.order : orderProp;
  const tableLabels = useTableLabels();

  const { data: addons = [] } = useQuery<AddonItem[]>({
    queryKey: ["addons"],
    queryFn: () => api.addons.getAll(),
    enabled: isOpen && !!orderProp,
  });
  const addonMap = useMemo(() => Object.fromEntries(addons.map(a => [a.id, a.name])), [addons]);

  // Escape closes the ticket (unless the receipt viewer is open on top).
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (selectedReceipt) setSelectedReceipt(null);
      else { setUpdated(null); onClose(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, selectedReceipt, onClose]);

  if (!isOpen || !order) return null;

  const isPaid = order.paymentStatus === "PAID";
  const isRefunded = order.paymentStatus === "REFUNDED";
  const payments = order.payments || [];
  const close = () => { setUpdated(null); onClose(); };

  const getItemImage = (menuItemId: string) => {
    const mi = menu.find(m => m.id === menuItemId);
    if (!mi) return null;
    const path = mi.imageUrl || mi.image;
    if (!path) return null;
    return path.startsWith("http") || path.startsWith("/") ? path : `/uploads/${path}`;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "COMPLETED": return "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300";
      case "READY": return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400 border-emerald-300";
      case "SERVED": return "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400 border-blue-300";
      case "PREPARING": return "bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-400 border-purple-300";
      case "CANCELLED": return "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400 border-red-300";
      default: return "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 border-amber-300";
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto" onClick={close}>
      <div className="bg-card w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200" onClick={e => e.stopPropagation()}>
        
        {/* Header */}
        <div className="p-5 border-b bg-muted/20 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-black tracking-tight">#{orderTicketNumber(order)}</h2>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${getStatusColor(order.status)}`}>
                {order.status}
              </span>
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${isPaid ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" : isRefunded ? "bg-red-500/10 text-red-600 border-red-500/30" : "bg-amber-500/10 text-amber-600 border-amber-500/30"}`}>
                {isPaid ? "PAID" : isRefunded ? "REFUNDED" : "UNPAID"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-2">
              <span>{order.tableId ? formatTableRef(order.tableId, tableLabels) : order.type}</span>
              {roundCount(order) > 1 && (
                <>
                  <span>•</span>
                  <span className="font-bold text-amber-600 dark:text-amber-400">{roundCount(order)} rounds</span>
                </>
              )}
              <span>•</span>
              <span>{new Date(order.createdAt).toLocaleString()}</span>
              {order.createdByName && (
                <>
                  <span>•</span>
                  <span>by {order.createdByName}</span>
                </>
              )}
            </p>
          </div>
          <button onClick={close} className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-6 max-h-[70vh] overflow-y-auto">
          {/* Review banner — opt-in. Customers can't place orders (view-only
              public site), so a PENDING ticket is a staff order already queued
              for the kitchen; only callers that pass handlers get this. */}
          {(onAcceptOrder || onRejectOrder) && (order.status === "PENDING" || order.status === "DRAFT") && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-xs text-amber-700 dark:text-amber-400 uppercase tracking-wide flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber-500 animate-ping" />
                  Order Submitted — Pending Staff Approval
                </span>
                <span className="text-[11px] text-muted-foreground font-medium">Verify ticket items</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={async () => {
                    if (onAcceptOrder) {
                      onAcceptOrder(order);
                    } else {
                      await api.orders.updateStatus(order.id, "PREPARING");
                    }
                    close();
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md active:scale-95 transition-all flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Accept & Send to Kitchen</span>
                </button>
                <button
                  onClick={async () => {
                    if (onRejectOrder) {
                      onRejectOrder(order);
                    } else {
                      await api.orders.updateStatus(order.id, "CANCELLED");
                    }
                    close();
                  }}
                  className="py-2.5 px-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 font-bold text-xs border border-red-500/30 active:scale-95 transition-all flex items-center justify-center gap-1.5"
                >
                  <X className="h-4 w-4" />
                  <span>Reject Order</span>
                </button>
              </div>
            </div>
          )}

          {order.status === "CANCELLED" && (
            <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/5 text-sm">
              <div className="font-bold text-red-700 dark:text-red-400">
                {order.mergedInto ? "Moved to another table" : "Cancelled"}
              </div>
              {order.cancelReason && <div className="text-xs text-muted-foreground mt-0.5">{order.cancelReason}</div>}
              {order.cancelledByName && (
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  by {order.cancelledByName}{order.cancelledAt ? ` · ${new Date(order.cancelledAt).toLocaleString()}` : ""}
                </div>
              )}
            </div>
          )}

          <DeliveryInfo order={order} />

          {/* Live Stepper */}
          <OrderProgressStepper status={order.status} orderType={order.type} />

          {/* Order Items — grouped into round tickets, each with its own state */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
              <Receipt className="h-3.5 w-3.5" /> Round Tickets ({order.items?.length || 0} items)
            </h3>
            <div className="space-y-4">
              {groupItemsByRound(order.items).map(({ round, items }) => {
                const fallback = hasItemStatuses(order.items) ? undefined : order.status;
                const rStatus = roundStatus(items, fallback);
                const extended = round > 1;
                return (
                  <div key={round} className="rounded-2xl border overflow-hidden">
                    {/* Ticket header */}
                    <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-muted/40 border-b">
                      <div className="flex items-center gap-2 min-w-0">
                        {extended && <RotateCcw className="h-3.5 w-3.5 shrink-0 text-amber-500" />}
                        <span className={`text-[10px] font-black uppercase tracking-wider ${extended ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"}`}>
                          {extended ? `Round ${round} · Added later` : "Original ticket"}
                        </span>
                        <span className="text-[11px] text-muted-foreground font-medium">
                          {items.length} item{items.length !== 1 ? "s" : ""}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wide ${statusChipClass(rStatus)}`}>
                          {statusLabel(rStatus)}
                        </span>
                        <span className="font-mono text-xs font-bold text-muted-foreground">{formatETB(roundTotal(items))}</span>
                      </div>
                    </div>

                    <div className="p-3 space-y-2.5">
                      {items.map((item, idx) => {
                        const img = getItemImage(item.menuItemId);
                        const aNames = addonNames(item.selectedAddons, addonMap);
                        const voided = item.status === "CANCELLED";

                        return (
                          <div key={item.id || idx} className={`p-3 rounded-xl border bg-background/50 space-y-1.5 ${voided ? "opacity-60" : ""}`}>
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                {img ? (
                                  <img src={img} alt={item.name} className="h-10 w-10 rounded-lg object-cover shrink-0 border" />
                                ) : (
                                  <div className="h-10 w-10 rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold flex items-center justify-center text-xs shrink-0 border border-amber-500/20">
                                    {item.quantity}×
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className={`font-bold text-sm truncate ${voided ? "line-through" : ""}`}>{item.quantity}× {item.name}</div>
                                  {voided && (
                                    <p className="text-[11px] font-semibold text-red-600 dark:text-red-400 truncate">
                                      Not billed{item.cancelReason ? ` — ${item.cancelReason}` : ""}
                                    </p>
                                  )}
                                  {item.specialInstructions && (
                                    <p className="text-xs text-amber-600 dark:text-amber-400 italic truncate">
                                      &ldquo;{item.specialInstructions}&rdquo;
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className={`font-mono font-bold text-sm shrink-0 ${voided ? "line-through text-muted-foreground" : ""}`}>
                                {formatETB(item.price * item.quantity)}
                              </div>
                            </div>

                            {/* Add-ons */}
                            {aNames.length > 0 && (
                              <div className="pl-4 space-y-0.5 text-xs text-muted-foreground border-l-2 border-amber-500/40">
                                {aNames.map((aName, aIdx) => (
                                  <div key={aIdx} className="flex items-center gap-1 text-foreground">
                                    <span className="text-amber-500 font-bold">+</span>
                                    <span>{aName}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Financial Breakdown */}
          <div className="p-4 rounded-xl border bg-muted/10 space-y-2 text-sm">
            {order.subtotal !== undefined && order.subtotal > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>{formatETB(order.subtotal)}</span>
              </div>
            )}
            {order.tax !== undefined && order.tax > 0 && (
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>VAT</span>
                <span>{formatETB(order.tax)}</span>
              </div>
            )}
            {order.serviceCharge !== undefined && order.serviceCharge > 0 && (
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>Service charge</span>
                <span>{formatETB(order.serviceCharge)}</span>
              </div>
            )}
            {order.deliveryFee !== undefined && order.deliveryFee > 0 && (
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>Delivery fee</span>
                <span>{formatETB(order.deliveryFee)}</span>
              </div>
            )}
            {order.takeawayFee !== undefined && order.takeawayFee > 0 && (
              <div className="flex justify-between text-muted-foreground text-xs">
                <span>Takeaway fee</span>
                <span>{formatETB(order.takeawayFee)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-2 border-t font-black text-base">
              <span>Total Amount</span>
              <span className="text-lg text-emerald-600 dark:text-emerald-400">{formatETB(order.total)}</span>
            </div>
          </div>

          {/* Settled Payment Breakdown Section */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
              <CreditCard className="h-3.5 w-3.5" /> Payment Details
            </h3>

            {!isPaid && payments.length > 0 && (order.balanceDue ?? 0) > 0 && (
              <div className="mb-3 p-3 rounded-xl border bg-amber-500/5 border-amber-500/20 flex items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-sm text-amber-700 dark:text-amber-400">Balance due {formatETB(order.balanceDue ?? 0)}</div>
                  <div className="text-xs text-muted-foreground">Items were added after the earlier payment.</div>
                </div>
                {onSettle && (
                  <button
                    onClick={() => { close(); onSettle(order); }}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-md active:scale-95 transition-all shrink-0">
                    Settle
                  </button>
                )}
              </div>
            )}
            {payments.length > 0 ? (
              <div className="space-y-3">
                {payments.map(p => p.status === "REFUNDED" ? (
                  <div key={p.id} className="p-4 rounded-xl border bg-red-500/5 border-red-500/20 space-y-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <RotateCcw className="h-4 w-4 text-red-600 dark:text-red-400" />
                        <span className="font-bold text-sm uppercase tracking-wide">Refund · {p.method}</span>
                      </div>
                      <span className="font-mono font-black text-red-600 dark:text-red-400 text-sm">
                        −{formatETB(p.amount)}
                      </span>
                    </div>
                    {p.notes && <p className="text-xs text-muted-foreground">{p.notes}</p>}
                    <p className="text-[11px] text-muted-foreground">
                      {p.recordedByName ? `by ${p.recordedByName} · ` : ""}{new Date(p.createdAt).toLocaleString()}
                    </p>
                  </div>
                ) : (
                  <div key={p.id} className="p-4 rounded-xl border bg-emerald-500/5 dark:bg-emerald-950/20 border-emerald-500/20 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                        <span className="font-bold text-sm uppercase tracking-wide">{p.method || "Settled"}</span>
                      </div>
                      <span className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm">
                        {formatETB(p.amount || order.total)}
                      </span>
                    </div>

                    {p.transactionRef && (
                      <div className="flex items-center justify-between text-xs bg-background/80 p-2 rounded-lg border">
                        <span className="text-muted-foreground font-medium">Reference / TXN:</span>
                        <span className="font-mono font-bold text-foreground">{p.transactionRef}</span>
                      </div>
                    )}

                    {p.createdAt && (
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Paid At:</span>
                        <span>{new Date(p.createdAt).toLocaleString()}{p.recordedByName ? ` · ${p.recordedByName}` : ""}</span>
                      </div>
                    )}

                    {p.receiptUrl && (
                      <div className="pt-2 border-t border-emerald-500/20">
                        <p className="text-xs font-bold text-muted-foreground mb-2 flex items-center gap-1">
                          <ImageIcon className="h-3.5 w-3.5" /> Payment Proof / Receipt:
                        </p>
                        <button
                          onClick={() => setSelectedReceipt(p.receiptUrl!.startsWith("http") || p.receiptUrl!.startsWith("/") ? p.receiptUrl! : `/uploads/${p.receiptUrl}`)}
                          className="group relative w-full h-32 rounded-lg border bg-black/5 overflow-hidden hover:opacity-90 transition-opacity">
                          <img
                            src={p.receiptUrl.startsWith("http") || p.receiptUrl.startsWith("/") ? p.receiptUrl : `/uploads/${p.receiptUrl}`}
                            alt="Receipt proof"
                            className="w-full h-full object-cover"
                          />
                          <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white font-bold text-xs gap-1.5 transition-opacity">
                            <Eye className="h-4 w-4" /> Expand Receipt
                          </div>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : isPaid ? (
              <div className="p-4 rounded-xl border bg-emerald-500/5 dark:bg-emerald-950/20 border-emerald-500/20 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <div className="font-bold text-sm text-emerald-700 dark:text-emerald-400">Paid & Settled</div>
                    <div className="text-xs text-muted-foreground">Full bill of {formatETB(order.total)} cleared.</div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-xs">Settled</span>
              </div>
            ) : (
              <div className="p-4 rounded-xl border bg-amber-500/5 border-amber-500/20 flex items-center justify-between">
                <div>
                  <div className="font-bold text-sm text-amber-700 dark:text-amber-400">Payment Pending</div>
                  <div className="text-xs text-muted-foreground">Amount due: {formatETB(order.balanceDue ?? order.total)}</div>
                </div>
                {onSettle && (
                  <button
                    onClick={() => { close(); onSettle(order); }}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-md active:scale-95 transition-all">
                    Settle Payment
                  </button>
                )}
              </div>
            )}
          </div>

          <OrderControls order={order} onUpdated={(next) => setUpdated({ from: orderProp!.id, order: next })} />
        </div>

        {/* Footer */}
        <div className="p-3 border-t bg-muted/20 text-center">
          <span className="text-[11px] text-muted-foreground font-medium">Tap outside to close</span>
        </div>
      </div>

      {/* Receipt Lightbox Modal */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 animate-in fade-in duration-200" onClick={() => setSelectedReceipt(null)}>
          <div className="relative max-w-2xl w-full bg-card rounded-2xl overflow-hidden border p-2" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center p-3 border-b">
              <span className="font-bold text-sm flex items-center gap-1.5">
                <Receipt className="h-4 w-4" /> Payment Receipt Proof
              </span>
              <button onClick={() => setSelectedReceipt(null)} className="p-1 rounded-lg hover:bg-accent">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-2 max-h-[80vh] overflow-auto flex items-center justify-center bg-black/5">
              <img src={selectedReceipt} alt="Receipt proof expanded" className="max-w-full max-h-[70vh] rounded-lg object-contain shadow-lg" />
            </div>
            <div className="p-3 border-t flex justify-end">
              <a href={selectedReceipt} target="_blank" rel="noopener noreferrer" className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-bold text-xs flex items-center gap-1.5">
                <ExternalLink className="h-3.5 w-3.5" /> Open Full Image
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

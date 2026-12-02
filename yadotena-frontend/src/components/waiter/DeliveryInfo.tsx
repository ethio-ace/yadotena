"use client";

import { Order } from "@/types";
import { Phone, MapPin, Banknote, Landmark, MessageSquareText, ShieldCheck, ShieldAlert, ShieldX } from "lucide-react";
import { formatETB } from "@/lib/currency";
import { formatPaymentMethod } from "@/lib/owner";
import { cn } from "@/lib/utils";

/**
 * Who / where / how-they-pay for a delivery ticket. The phone is a tap-to-call
 * link. Website deliveries carry the customer's transfer screenshot: check it
 * arrived (amount + account) before accepting — accepting records the payment.
 */
export function DeliveryInfo({ order, className }: { order: Order; className?: string }) {
  if (order.type !== "DELIVERY") return null;
  const transfer = order.paymentPreference === "TRANSFER";
  return (
    <div className={cn("rounded-xl border border-violet-500/30 bg-violet-500/5 px-3 py-2.5 space-y-1.5 text-sm", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-black truncate">{order.customerName || "Delivery customer"}</span>
        {order.customerPhone && (
          <a
            href={`tel:${order.customerPhone}`}
            onClick={(e) => e.stopPropagation()}
            className="h-9 px-3 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-black flex items-center gap-1.5 shrink-0 tabular-nums"
          >
            <Phone className="h-3.5 w-3.5" /> {order.customerPhone}
          </a>
        )}
      </div>
      {order.deliveryAddress && (
        <p className="flex items-start gap-1.5 text-muted-foreground">
          <MapPin className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span className="text-foreground font-medium">{order.deliveryAddress}</span>
        </p>
      )}
      {order.notes && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400 font-bold">
          <MessageSquareText className="h-3.5 w-3.5 mt-0.5 shrink-0" /> {order.notes}
        </p>
      )}
      {order.paymentProofStatus ? (
        <PaymentProof order={order} />
      ) : order.paymentPreference && (
        <p className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
          {transfer ? <Landmark className="h-3.5 w-3.5" /> : <Banknote className="h-3.5 w-3.5" />}
          {transfer ? "Will transfer before delivery — check it arrived" : "Pays on delivery (cash / mobile money)"}
        </p>
      )}
    </div>
  );
}

function PaymentProof({ order }: { order: Order }) {
  const status = order.paymentProofStatus;
  const method = order.paymentProofMethod ? formatPaymentMethod(order.paymentProofMethod) : "transfer";
  const tone =
    status === "APPROVED" ? "text-emerald-700 dark:text-emerald-400"
    : status === "REJECTED" ? "text-red-600 dark:text-red-400"
    : "text-amber-700 dark:text-amber-400";
  const Icon = status === "APPROVED" ? ShieldCheck : status === "REJECTED" ? ShieldX : ShieldAlert;
  const label =
    status === "APPROVED" ? `Payment verified · ${method}`
    : status === "REJECTED" ? "Payment not confirmed"
    : `Check payment: ${formatETB(order.total)} via ${method}`;
  return (
    <div className="flex items-start gap-3 pt-1">
      {order.paymentProofUrl && (
        <a
          href={order.paymentProofUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="shrink-0"
          title="Open the payment screenshot"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={order.paymentProofUrl} alt="Customer payment screenshot" className="h-20 w-16 rounded-lg object-cover border" />
        </a>
      )}
      <div className="min-w-0 text-xs space-y-0.5">
        <p className={cn("font-black flex items-center gap-1.5", tone)}>
          <Icon className="h-3.5 w-3.5 shrink-0" /> {label}
        </p>
        {order.paymentProofReference && (
          <p className="text-muted-foreground break-all">Transaction ID: <span className="font-mono font-bold text-foreground">{order.paymentProofReference}</span></p>
        )}
        {status === "PENDING" && (
          <p className="text-muted-foreground">Tap the screenshot to enlarge. Match the amount and our account, then accept.</p>
        )}
      </div>
    </div>
  );
}

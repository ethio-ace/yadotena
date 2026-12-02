"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

export interface PaymentAccount {
  id?: string;
  name: string;
  code?: string;
  type?: string;
  accountNumber?: string;
  accountName?: string;
  instructions?: string;
}

/**
 * One receiving account: number (copyable) and holder name on their own rows,
 * so a long name or number wraps instead of being cut off on a phone.
 */
export function PaymentAccountCard({ account }: { account: PaymentAccount }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!account.accountNumber) return;
    try {
      await navigator.clipboard.writeText(account.accountNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked — the number is still selectable.
    }
  };

  return (
    <div className="rounded-2xl border bg-card p-3.5 space-y-3">
      <p className="text-sm font-black leading-tight break-words">{account.name}</p>
      {account.accountNumber && (
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
            Account / phone number
          </span>
          <div className="mt-1 flex items-center gap-2">
            <span className="flex-1 min-w-0 font-mono text-lg font-black text-primary select-all break-all leading-snug">
              {account.accountNumber}
            </span>
            <button
              type="button"
              onClick={copy}
              className="h-10 px-3 rounded-xl border text-xs font-bold flex items-center gap-1.5 shrink-0 hover:bg-muted"
            >
              {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
      {account.accountName && (
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">Account holder</span>
          <span className="mt-0.5 block text-base font-bold text-foreground break-words leading-snug">
            {account.accountName}
          </span>
        </div>
      )}
      {account.instructions && (
        <p className="text-xs text-muted-foreground leading-relaxed break-words">{account.instructions}</p>
      )}
    </div>
  );
}

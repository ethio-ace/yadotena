"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { MenuCategory } from "@/types";

/** Per-category packaging fee, charged per item on takeaway and delivery orders. */
export function TakeawayFeesManager() {
  const queryClient = useQueryClient();
  const { data: categories = [], isLoading } = useQuery<MenuCategory[]>({
    queryKey: ["categories"],
    queryFn: api.categories.getAll,
  });
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const changed = categories.filter((c) => {
    const v = drafts[c.id];
    return v !== undefined && v !== "" && Number(v) >= 0 && Number(v) !== Number(c.takeawayFee ?? 0);
  });

  const save = useMutation({
    mutationFn: () =>
      Promise.all(changed.map((c) => api.categories.update(c.id, { takeawayFee: Number(drafts[c.id]) }))),
    onSuccess: () => {
      setDrafts({});
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      setSavedAt(Date.now());
      setTimeout(() => setSavedAt(null), 3000);
    },
  });

  if (isLoading) return <p className="text-sm text-muted-foreground animate-pulse">Loading categories…</p>;
  if (categories.length === 0) return <p className="text-sm text-muted-foreground">No menu categories yet.</p>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {categories.map((c) => (
          <label key={c.id} className="flex items-center gap-3 rounded-xl border p-3">
            <span className="text-lg" aria-hidden>{c.icon}</span>
            <span className="flex-1 min-w-0 truncate text-sm font-semibold">{c.name}</span>
            <Input
              type="number"
              min={0}
              inputMode="decimal"
              aria-label={`Takeaway fee for ${c.name} (ETB per item)`}
              value={drafts[c.id] ?? String(Number(c.takeawayFee ?? 0))}
              onChange={(e) => setDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
              className="w-24 h-10 rounded-lg text-right tabular-nums"
            />
            <span className="text-xs text-muted-foreground">ETB</span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button
          type="button"
          onClick={() => save.mutate()}
          disabled={changed.length === 0 || save.isPending}
          className="rounded-xl"
        >
          {save.isPending ? "Saving…" : "Save takeaway fees"}
        </Button>
        {savedAt && <span className="text-sm text-primary font-semibold">Saved</span>}
        {save.isError && <span className="text-sm text-destructive">Could not save — try again.</span>}
      </div>
    </div>
  );
}

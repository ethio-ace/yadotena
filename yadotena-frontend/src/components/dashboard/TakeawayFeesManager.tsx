"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { MenuCategory } from "@/types";

/** Per-category packaging fee, charged per package on takeaway and delivery orders. */
type Draft = { fee?: string; perPackage?: string };
const valid = (v: string | undefined, min: number) => v !== undefined && v !== "" && Number(v) >= min;
export function TakeawayFeesManager() {
  const queryClient = useQueryClient();
  const { data: categories = [], isLoading } = useQuery<MenuCategory[]>({
    queryKey: ["categories"],
    queryFn: api.categories.getAll,
  });
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const updatesFor = (c: MenuCategory): Partial<MenuCategory> => {
    const d = drafts[c.id] ?? {};
    const u: Partial<MenuCategory> = {};
    if (valid(d.fee, 0) && Number(d.fee) !== Number(c.takeawayFee ?? 0)) u.takeawayFee = Number(d.fee);
    if (valid(d.perPackage, 1) && Math.floor(Number(d.perPackage)) !== Number(c.itemsPerPackage ?? 1))
      u.itemsPerPackage = Math.floor(Number(d.perPackage));
    return u;
  };
  const changed = categories.filter((c) => Object.keys(updatesFor(c)).length > 0);
  const setDraft = (id: string, patch: Draft) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));

  const save = useMutation({
    mutationFn: () =>
      Promise.all(changed.map((c) => api.categories.update(c.id, updatesFor(c)))),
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
          <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border p-3">
            <span className="text-lg" aria-hidden>{c.icon}</span>
            <span className="flex-1 min-w-0 truncate text-sm font-semibold">{c.name}</span>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Input
                type="number"
                min={0}
                inputMode="decimal"
                aria-label={`Takeaway fee for ${c.name} (ETB per package)`}
                value={drafts[c.id]?.fee ?? String(Number(c.takeawayFee ?? 0))}
                onChange={(e) => setDraft(c.id, { fee: e.target.value })}
                className="w-20 h-10 rounded-lg text-right tabular-nums text-foreground"
              />
              ETB
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Input
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                aria-label={`Dishes of ${c.name} per package`}
                value={drafts[c.id]?.perPackage ?? String(c.itemsPerPackage ?? 1)}
                onChange={(e) => setDraft(c.id, { perPackage: e.target.value })}
                className="w-14 h-10 rounded-lg text-right tabular-nums text-foreground"
              />
              per pack
            </label>
          </div>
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

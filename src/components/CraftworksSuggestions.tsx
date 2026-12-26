import { useMemo, useState } from 'react';
import { Hammer, CheckCircle2, AlertCircle, ChevronDown, ChevronUp, Minus, Plus, Link2, ChevronRight, RefreshCw } from 'lucide-react';
import type { Quest } from '../types';
import { useStore } from '../store';
import { ItemIcon } from './ItemIcon';
import { PASSIVE_INPUTS } from '../data/passiveMaterials';
import { planCraftworksSlots, type DirectItem } from '../craftworksSlotPlan';
import { buildRecipeMap } from '../recipeMap';

// Stable defaults, so the planning memo doesn't rerun on every render.
const NO_QUESTS: Quest[] = [];
const NO_DIRECT_ITEMS: DirectItem[] = [];

interface Props {
  quests: Quest[];
  nextUpQuests?: Quest[];
  questlineOnly?: boolean;
  noFiller?: boolean;
  directItems?: DirectItem[];
  subtitle?: string;
}

export function CraftworksSuggestions({ quests, nextUpQuests = NO_QUESTS, questlineOnly = false, noFiller = false, directItems = NO_DIRECT_ITEMS, subtitle = 'auto-chain order' }: Props) {
  const { inventory, inventoryMax, craftingRecipes, craftworksSlots, setCraftworksSlots } = useStore();
  const [expandedSlot, setExpandedSlot] = useState<number | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<number>>(new Set());

  const toggleGroup = (groupIdx: number) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupIdx)) next.delete(groupIdx);
      else next.add(groupIdx);
      return next;
    });

  const recipeMap = useMemo(() => buildRecipeMap(craftingRecipes), [craftingRecipes]);

  const suggestions = useMemo(
    () => planCraftworksSlots({
      quests, nextUpQuests, directItems, inventory, inventoryMax, recipeMap, craftworksSlots, questlineOnly, noFiller,
    }),
    [quests, nextUpQuests, directItems, inventory, inventoryMax, recipeMap, craftworksSlots, questlineOnly, noFiller],
  );

  const displaySlots = suggestions.slice(0, Math.max(craftworksSlots, 0));

  const slotReadiness = useMemo(() => {
    return displaySlots.map((candidate, slotIdx) => {
      const virtual: Record<string, number> = { ...inventory };
      for (let i = 0; i < slotIdx; i++) {
        const prior = displaySlots[i];
        virtual[prior.item] = (virtual[prior.item] ?? 0) + prior.deficit;
      }
      const ingredientStatus = candidate.recipe.ingredients.map(({ item: ing, quantity: ingQty }) => {
        const totalNeeded = ingQty * candidate.deficit;
        const haveNow = virtual[ing] ?? 0;
        return { item: ing, totalNeeded, haveNow, ok: haveNow >= totalNeeded };
      });
      return { canCraft: ingredientStatus.every((s) => s.ok), ingredientStatus };
    });
  }, [displaySlots, inventory]);

  // Group slots by component (union-find id) — items sharing ingredients or raw mats cluster together
  const chainGroups = useMemo(() => {
    type Group = {
      componentId: string;
      indices: number[];
      isPassiveChain: boolean;
      label: string;
      flowArrow: string | null;
    };
    const groups: Group[] = [];

    for (let i = 0; i < displaySlots.length; i++) {
      const slot = displaySlots[i];
      const compId = slot.componentId;
      const last = groups[groups.length - 1];
      if (last && last.componentId === compId) {
        last.indices.push(i);
      } else {
        const mats = slot.componentMaterials;
        const isPassive = mats.length > 0 && mats.every((m) => PASSIVE_INPUTS.has(m));
        groups.push({
          componentId: compId,
          indices: [i],
          isPassiveChain: isPassive,
          label: mats.length > 0 ? mats.join(' · ') : (slot.anchorMaterial ?? ''),
          flowArrow: null,
        });
      }
    }

    // Second pass: detect ingredient→product flow arrows within each multi-item group
    for (const g of groups) {
      if (g.indices.length < 2) continue;
      const groupItemSet = new Set(g.indices.map((i) => displaySlots[i].item.toLowerCase()));
      for (const i of g.indices) {
        const slot = displaySlots[i];
        for (const { item: ing } of slot.recipe.ingredients) {
          if (groupItemSet.has(ing.toLowerCase()) && ing.toLowerCase() !== slot.item.toLowerCase()) {
            g.flowArrow = `${ing} → ${slot.item}`;
            break;
          }
        }
        if (g.flowArrow) break;
      }
    }

    return groups;
  }, [displaySlots]);

  if (quests.length === 0 && nextUpQuests.length === 0 && directItems.length === 0) return null;

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}
    >
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div
        className="flex items-center gap-3 px-4 py-3"
        style={{ borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <Hammer size={14} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
          <span
            className="text-sm font-semibold"
            style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}
          >
            Craftworks
          </span>
          <span className="text-xs hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
            {subtitle}
          </span>
        </div>

        {/* Slot counter */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Slots</span>
          <button
            onClick={() => setCraftworksSlots(Math.max(1, craftworksSlots - 1))}
            className="w-7 h-7 flex items-center justify-center rounded-lg"
            style={{ background: 'var(--surface-inset)', border: '1px solid var(--border-default)', color: 'var(--text-muted)' }}
            aria-label="Fewer slots"
          >
            <Minus size={11} />
          </button>
          <span
            className="text-sm font-bold w-5 text-center tabular-nums"
            style={{ color: 'var(--text-primary)' }}
          >
            {craftworksSlots}
          </span>
          <button
            onClick={() => setCraftworksSlots(craftworksSlots + 1)}
            className="w-7 h-7 flex items-center justify-center rounded-lg"
            style={{ background: 'var(--surface-inset)', border: '1px solid var(--border-default)', color: 'var(--text-muted)' }}
            aria-label="More slots"
          >
            <Plus size={11} />
          </button>
        </div>
      </div>

      {/* ── Empty state ─────────────────────────────────────────────────── */}
      {displaySlots.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <CheckCircle2 size={22} className="mx-auto mb-2" style={{ color: 'var(--accent-green)' }} />
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Nothing to craft — all needed items are stocked.
          </p>
        </div>
      ) : (
        <div>
          {Array.from({ length: Math.ceil(displaySlots.length / 5) }, (_, pageIdx) => {
            const pageStart = pageIdx * 5;
            const pageEnd = Math.min(pageStart + 5, displaySlots.length);
            const pageSlots = displaySlots.slice(pageStart, pageEnd);
            const isCollapsed = collapsedGroups.has(pageIdx);
            const pageReadyCount = pageSlots.filter((_, i) => slotReadiness[pageStart + i]?.canCraft).length;

            return (
              <div key={pageIdx} style={{ borderBottom: pageIdx < Math.ceil(displaySlots.length / 5) - 1 ? '2px solid var(--border-subtle)' : undefined }}>
                {/* Group header */}
                <button
                  className="w-full flex items-center gap-2 px-4 py-2.5 text-left transition-colors hover:opacity-80"
                  style={{ background: 'var(--surface-inset)' }}
                  onClick={() => toggleGroup(pageIdx)}
                >
                  {isCollapsed
                    ? <ChevronRight size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    : <ChevronDown size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  }
                  <span className="text-xs font-semibold flex-1" style={{ color: 'var(--text-secondary)' }}>
                    Slots {pageStart + 1}–{pageEnd}
                  </span>
                  <span className="text-[11px]" style={{ color: pageReadyCount === pageSlots.length ? 'var(--accent-green)' : 'var(--text-muted)' }}>
                    {pageReadyCount}/{pageSlots.length} ready
                  </span>
                </button>

                {!isCollapsed && pageSlots.map((candidate, localIdx) => {
                  const slotIdx = pageStart + localIdx;

                  const chainGroup = chainGroups.find(g => g.indices.includes(slotIdx));
                  const isChainStart = chainGroup && chainGroup.label && chainGroup.indices.length > 1 && chainGroup.indices[0] === slotIdx;
                  const isPassiveChain = chainGroup?.isPassiveChain ?? false;
                  const isFullyPassive = candidate.passiveScore >= 1;

                  const { canCraft, ingredientStatus } = slotReadiness[slotIdx];
                  const isExpanded = expandedSlot === slotIdx;
                  const pct = candidate.needed > 0 ? Math.min(1, candidate.have / candidate.needed) : 1;
                  const isLast = localIdx === pageSlots.length - 1;

                  return (
                    <div key={candidate.item}>
                      {/* Chain sub-header */}
                      {isChainStart && (
                        <div
                          className="flex items-center gap-1.5 px-4 py-1.5 flex-wrap"
                          style={{
                            background: isPassiveChain
                              ? 'color-mix(in srgb, var(--accent-green-bg) 60%, transparent)'
                              : 'color-mix(in srgb, var(--accent-blue-bg) 50%, transparent)',
                            borderTop: '1px solid var(--border-subtle)',
                            borderBottom: '1px solid var(--border-subtle)',
                          }}
                        >
                          {isPassiveChain
                            ? <RefreshCw size={10} style={{ color: 'var(--accent-green)', flexShrink: 0 }} />
                            : <Link2 size={10} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
                          }
                          <span
                            className="text-[10px] font-semibold uppercase tracking-wider"
                            style={{ color: isPassiveChain ? 'var(--accent-green)' : 'var(--accent-blue)' }}
                          >
                            {chainGroup!.flowArrow ?? chainGroup!.label}
                          </span>
                          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            · slots {chainGroup!.indices.map(i => i + 1).join(', ')}
                            {isPassiveChain && ' · auto-refills from passive resources'}
                            {!isPassiveChain && !chainGroup!.flowArrow && ' · shared ingredients'}
                            {!isPassiveChain && chainGroup!.flowArrow && ' · ingredient chain'}
                          </span>
                        </div>
                      )}

                      <div style={{ borderBottom: isLast ? undefined : '1px solid var(--border-subtle)' }}>
                        <button
                          className="w-full px-3 py-2.5 text-left"
                          style={{ background: isExpanded ? 'color-mix(in srgb, var(--surface-inset) 70%, transparent)' : undefined }}
                          onClick={() => setExpandedSlot(isExpanded ? null : slotIdx)}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold"
                              style={{ background: 'var(--accent-blue-bg)', color: 'var(--accent-blue)', border: '1px solid var(--accent-blue-border)' }}
                            >
                              {slotIdx + 1}
                            </span>
                            <span className="text-sm font-medium flex-1 min-w-0 truncate" style={{ color: 'var(--text-primary)' }}>
                              {candidate.item}
                            </span>
                            <div className="flex items-center gap-1 flex-shrink-0">
                              {/* Passive inputs badges */}
                              {candidate.passiveInputs.length > 0 && (
                                <span
                                  className="text-[9px] px-1.5 py-0.5 rounded font-semibold leading-none hidden sm:inline-flex items-center gap-0.5"
                                  style={{ background: 'var(--accent-green-bg)', color: 'var(--accent-green)', border: '1px solid var(--accent-green-border)' }}
                                  title={`Uses passive inputs: ${candidate.passiveInputs.join(', ')}`}
                                >
                                  {isFullyPassive && <RefreshCw size={8} />}
                                  {candidate.passiveInputs.join('+')}
                                </span>
                              )}
                              {candidate.priority === 'filler' && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded font-semibold leading-none hidden xs:inline" style={{ background: 'var(--surface-inset)', color: 'var(--text-muted)', border: '1px solid var(--border-subtle)' }}>
                                  filler
                                </span>
                              )}
                              {candidate.isIntermediate && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded font-semibold leading-none hidden xs:inline" style={{ background: 'var(--accent-purple-bg)', color: 'var(--accent-purple)', border: '1px solid var(--accent-purple-border)' }}>
                                  ingredient
                                </span>
                              )}
                              {candidate.priority === 'nextup' && !candidate.isIntermediate && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded font-semibold leading-none hidden xs:inline" style={{ background: 'var(--accent-yellow-bg)', color: 'var(--accent-yellow)', border: '1px solid var(--accent-yellow-border)' }}>
                                  next
                                </span>
                              )}
                              {canCraft ? (
                                <CheckCircle2 size={13} style={{ color: 'var(--accent-green)' }} />
                              ) : (
                                <AlertCircle size={13} style={{ color: 'var(--accent-orange)' }} />
                              )}
                              {isExpanded ? (
                                <ChevronUp size={12} style={{ color: 'var(--text-muted)' }} />
                              ) : (
                                <ChevronDown size={12} style={{ color: 'var(--text-muted)' }} />
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 mt-1 ml-7">
                            <span className="text-xs flex-1 min-w-0 truncate" style={{ color: 'var(--text-muted)' }}>
                              {candidate.priority === 'filler'
                                ? `auto-refills from ${candidate.passiveInputs.join(', ')}`
                                : candidate.isIntermediate
                                ? 'needed as ingredient'
                                : candidate.questNames.join(' · ')}
                            </span>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
                                {candidate.priority === 'filler'
                                  ? `${candidate.have.toLocaleString()} stocked`
                                  : `${candidate.have.toLocaleString()}/${candidate.needed.toLocaleString()}`}
                              </span>
                              {candidate.priority !== 'filler' && (
                                <div className="w-12 h-1 rounded-full overflow-hidden flex-shrink-0" style={{ background: 'var(--surface-inset)' }}>
                                  <div className="h-full rounded-full" style={{ width: `${pct * 100}%`, background: pct >= 1 ? 'var(--accent-green)' : 'var(--accent-blue)' }} />
                                </div>
                              )}
                            </div>
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="px-3 pb-3" style={{ background: 'var(--surface-inset)', borderTop: '1px solid var(--border-subtle)' }}>
                            {candidate.priority === 'filler' ? (
                              <div className="pt-2.5">
                                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                  Filler slot — keeps Craftworks running automatically using passive resources
                                  ({candidate.passiveInputs.join(', ')} regenerate on their own).
                                  No user action needed once queued.
                                </p>
                                <p className="text-[10px] font-semibold uppercase tracking-wider pt-2.5 pb-1.5" style={{ color: 'var(--text-muted)' }}>
                                  Ingredients (per craft)
                                </p>
                                <div className="space-y-1">
                                  {candidate.recipe.ingredients.map(({ item: ing, quantity: ingQty }) => (
                                    <div key={ing} className="flex items-center justify-between gap-2 text-xs">
                                      <span style={{ color: 'var(--text-secondary)' }}><ItemIcon item={ing} />{ing}</span>
                                      <span className="tabular-nums font-medium" style={{ color: 'var(--accent-green)' }}>×{ingQty}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <>
                                <p className="text-[10px] font-semibold uppercase tracking-wider pt-2.5 pb-2" style={{ color: 'var(--text-muted)' }}>
                                  Ingredients for {candidate.deficit.toLocaleString()} × {candidate.item}
                                </p>
                                <div className="space-y-1.5">
                                  {ingredientStatus.map(({ item: ing, totalNeeded, haveNow, ok }) => {
                                    const isPassiveIng = PASSIVE_INPUTS.has(ing);
                                    return (
                                      <div key={ing} className="flex items-center justify-between gap-2 text-xs">
                                        <span className="flex items-center gap-1 truncate" style={{ color: ok ? 'var(--text-secondary)' : 'var(--accent-orange)' }}>
                                          {isPassiveIng && <RefreshCw size={9} style={{ color: 'var(--accent-green)', flexShrink: 0 }} />}
                                          <ItemIcon item={ing} />{ing}
                                        </span>
                                        <span className="tabular-nums flex-shrink-0 font-medium" style={{ color: ok ? 'var(--accent-green)' : 'var(--accent-orange)' }}>
                                          {haveNow.toLocaleString()} / {totalNeeded.toLocaleString()}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                                {!canCraft && (
                                  <p className="text-[11px] mt-2.5 italic" style={{ color: 'var(--text-muted)' }}>
                                    Earlier slots supply missing ingredients once crafted.
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}

      {/* Footer */}
      <div
        className="px-4 py-2 flex items-center gap-2 flex-wrap"
        style={{ borderTop: '1px solid var(--border-subtle)', background: 'var(--surface-inset)' }}
      >
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <RefreshCw size={10} style={{ color: 'var(--accent-green)', flexShrink: 0 }} />
          <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
            {[...PASSIVE_INPUTS].join(' · ')} regenerate automatically — items using only these keep Craftworks running without intervention
          </span>
        </div>
        {suggestions.length > craftworksSlots && (
          <span className="text-[11px] flex-shrink-0" style={{ color: 'var(--text-muted)' }}>
            +{suggestions.length - craftworksSlots} more — add slots to include
          </span>
        )}
      </div>
    </div>
  );
}

import { useState, useMemo, createContext, useContext } from 'react';
import {
  ChevronDown, CheckCircle2, Hammer, MapPin,
  Lock, Sprout, Building2, Clock, Landmark, Fish, Compass, Gift, Gem, Store, AlertTriangle,
} from 'lucide-react';
import type { Quest } from '../types';
import {
  parseItems, formatDuration, formatDoneBy, compareQuests,
} from '../utils';
import { getQuestStatus } from '../utils';
import { useStore } from '../store';
import { getPrereq, getUnlocks, chainLabel } from '../questChains';
import { splitQuestNumber } from '../questNeeds';
import {
  getItemTierData, collectingTier, itemTiers, remainingNeeds, gatherHint, baseMaterials, locationGroups,
  rankFocusQuestlines, otherLineRewards, nextBlocked, itemsGatheredPct, overCapItems, focusBottlenecks, filterQuests,
} from '../questFocus';
import type { ItemData, Tier, RewardSource, QuestFilter } from '../questFocus';
import { ItemLocationPanel } from './ItemLocationPanel';
import { CraftworksSuggestions } from './CraftworksSuggestions';
import { allQuests } from '../data/quests';
import { bestDrop, formatRate, sourceHint } from '../data/itemSources';
import { borgenOffers } from '../borgenShop';
import { BottleneckPanel } from './BottleneckPanel';
import { ItemIcon } from './ItemIcon';



const ATTEMPT_NOUN: Record<string, string> = { fishing: 'catches', explore: 'explores', mining: 'digs' };

// "~1,240 explores at Forest" for the remaining deficit, from buddy.farm drop rates
function DropEstimate({ item, type, deficit }: { item: string; type: string; deficit: number }) {
  const best = deficit > 0 ? bestDrop(item, type, deficit) : null;
  if (!best) return null;
  return (
    <span style={{ opacity: 0.75 }} title="Estimated from buddy.farm average drop rates">
      {' '}· ~{best.attempts.toLocaleString()} {ATTEMPT_NOUN[type]} at {best.location}
    </span>
  );
}

// ── Tier header ───────────────────────────────────────────────────────────────

// Items the tracked questline needs that a quest in another active questline
// gives as a reward — so you know it'll turn up there rather than farming it.
const OtherLineRewardsContext = createContext<Map<string, RewardSource[]>>(new Map());

function OtherLineRewardHint({ item, className = 'mt-0.5' }: { item: string; className?: string }) {
  const sources = useContext(OtherLineRewardsContext).get(item);
  if (!sources?.length) return null;
  const [first, ...rest] = sources;
  return (
    <p className={`text-xs flex items-center gap-1 ${className}`} style={{ color: 'var(--accent-purple)' }}>
      <Gift size={10} style={{ flexShrink: 0 }} />
      <span>
        {first.quantity.toLocaleString()}x reward from {first.questName}
        <span style={{ opacity: 0.75 }}>
          {' '}({first.questline}{first.isActive ? ', active now' : ''})
          {rest.length > 0 && (
            <span title={rest.map((r) => `${r.quantity.toLocaleString()}x from ${r.questName}`).join('\n')}>
              {' '}· +{rest.length} more quest{rest.length !== 1 ? 's' : ''}
            </span>
          )}
        </span>
      </span>
    </p>
  );
}

// Crafted items that are ingredients of other items being crafted, so they can be
// made first and labelled "used for …". `perQuest` is true in a single quest's
// list (Quests tab), where comparing an item's amount to the inventory cap makes sense.
interface CraftContextValue { usedBy: Map<string, string[]>; perQuest: boolean }
const CraftContext = createContext<CraftContextValue>({ usedBy: new Map(), perQuest: false });

function TierHeader({ label, hint, accent, icon }: { label: string; hint?: string; accent: string; icon: React.ReactNode }) {
  return (
    <div
      className="px-5 py-1.5 flex items-center gap-2"
      style={{ background: `var(--accent-${accent}-bg)`, borderBottom: `1px solid var(--accent-${accent}-border)` }}
    >
      <span style={{ color: `var(--accent-${accent})`, display: 'flex' }}>{icon}</span>
      <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: `var(--accent-${accent})` }}>{label}</span>
      {hint && <span className="text-[11px]" style={{ color: `var(--accent-${accent})`, opacity: 0.7 }}>{hint}</span>}
    </div>
  );
}

// ── Tier item row ─────────────────────────────────────────────────────────────

function TierItemRow({
  data, inventory, tier, openLoc, onToggleLoc, allNeededItems, inventoryMax,
}: {
  data: ItemData;
  inventory: Record<string, number>;
  tier: Tier;
  openLoc: boolean;
  onToggleLoc: () => void;
  allNeededItems: string[];
  inventoryMax: number;
}) {
  const { item, quantity, have, deficit, pct, recipe, directIngredients, rawMaterials,
    cropTime, grows, totalTime, seedsToBuy, seedsHave,
    isHoney, isCutlass, honey, honeyRadishHave, honeyGrows, cutlass, cutlassStaffHave } = data;
  const pctDisplay = Math.round(pct * 100);
  const { usedBy: usedByMap, perQuest } = useContext(CraftContext);
  const [showRaw, setShowRaw] = useState(false);
  const usedBy = deficit > 0 ? usedByMap.get(item) : undefined;

  const progressColor =
    tier === 'directCraft' ? 'var(--accent-blue)' :
    tier === 'rawCraft' ? 'var(--accent-purple)' :
    tier === 'craftingQueue' ? 'var(--accent-yellow)' :
    tier === 'crop' ? 'var(--accent-green)' :
    tier === 'farming' ? 'var(--accent-green)' :
    tier === 'fishing' ? 'var(--accent-blue)' :
    tier === 'explore' ? 'var(--accent-purple)' :
    tier === 'mining' ? 'var(--accent-red)' :
    'var(--accent-orange)';

  const valueColor =
    tier === 'directCraft' ? 'var(--accent-blue)' :
    tier === 'rawCraft' ? 'var(--accent-purple)' :
    tier === 'craftingQueue' ? 'var(--accent-yellow)' :
    'var(--accent-orange)';

  const rawDiffersFromDirect = tier === 'craftingQueue' && rawMaterials && directIngredients &&
    ([...rawMaterials.keys()].some(k => !directIngredients.has(k)) ||
     [...directIngredients.keys()].some(k => !rawMaterials.has(k)));
  const missingRaw = rawDiffersFromDirect
    ? [...rawMaterials!.entries()].filter(([ri, rq]) => (inventory[ri] ?? 0) < rq)
    : [];

  return (
    <div className="px-5 py-2.5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
      <div className="flex items-start justify-between gap-3 mb-1.5">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>

            {/* Craft tier badge */}
            {(tier === 'directCraft' || tier === 'rawCraft') && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                style={{
                  background: tier === 'directCraft' ? 'var(--accent-blue-bg)' : 'var(--accent-purple-bg)',
                  color: tier === 'directCraft' ? 'var(--accent-blue)' : 'var(--accent-purple)',
                  border: `1px solid var(--accent-${tier === 'directCraft' ? 'blue' : 'purple'}-border)`,
                }}>
                <Hammer size={9} /> craft ×{deficit.toLocaleString()}
              </span>
            )}
            {tier === 'craftingQueue' && recipe && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                style={{ background: 'var(--accent-yellow-bg)', color: 'var(--accent-yellow)', border: '1px solid var(--accent-yellow-border)' }}>
                <Hammer size={9} /> crafted
              </span>
            )}
            {(isHoney || isCutlass) && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                style={{ background: 'var(--accent-yellow-bg)', color: 'var(--accent-yellow)', border: '1px solid var(--accent-yellow-border)' }}>
                <Landmark size={9} /> temple
              </span>
            )}

            {/* AT CAP badge */}
            {have >= inventoryMax && (
              <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                style={{ background: 'var(--accent-orange-bg)', color: 'var(--accent-orange)', border: '1px solid var(--accent-orange-border)' }}>
                AT CAP
              </span>
            )}
            {perQuest && quantity > inventoryMax && (
              <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                title={`This quest needs ${quantity.toLocaleString()}, but you can only hold ${inventoryMax.toLocaleString()}`}
                style={{ background: 'var(--accent-red-bg)', color: 'var(--accent-red)', border: '1px solid var(--accent-red-border)' }}>
                OVER CAP
              </span>
            )}

            <button onClick={onToggleLoc} className="p-0.5 rounded transition-opacity hover:opacity-80"
              style={{ color: openLoc ? 'var(--accent-purple)' : 'var(--text-muted)' }} aria-label="Show locations">
              <MapPin size={11} />
            </button>
          </div>

          {/* Craft now — show all ingredients (all green) */}
          {tier === 'directCraft' && directIngredients && (
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
              {[...directIngredients.entries()].map(([ing, qty]) => {
                const haveIng = inventory[ing] ?? 0;
                return <span key={ing} className="text-xs" style={{ color: 'var(--accent-green)', fontFamily: 'var(--font-mono)' }}>✓ {ing} {haveIng.toLocaleString()}/{qty.toLocaleString()}</span>;
              })}
            </div>
          )}

          {/* Craft with prep — show direct ingredients with arrows for need-to-craft, plus raw materials (all green) */}
          {tier === 'rawCraft' && (
            <>
              {directIngredients && (
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
                  {[...directIngredients.entries()].map(([ing, qty]) => {
                    const haveIng = inventory[ing] ?? 0;
                    const ok = haveIng >= qty;
                    return <span key={ing} className="text-xs" style={{ color: ok ? 'var(--accent-green)' : 'var(--accent-orange)', fontFamily: 'var(--font-mono)' }}>
                      {ok ? '✓' : '→'} <ItemIcon item={ing} />{ing} {haveIng.toLocaleString()}/{qty.toLocaleString()}
                    </span>;
                  })}
                </div>
              )}
              {rawMaterials && (
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                  {[...rawMaterials.entries()].map(([ri, rq]) => {
                    const haveRaw = inventory[ri] ?? 0;
                    return <span key={ri} className="text-xs" style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>✓ {ri} {haveRaw.toLocaleString()}/{rq.toLocaleString()}</span>;
                  })}
                </div>
              )}
            </>
          )}

          {/* Crafting queue — show ✓/✗ for each ingredient */}
          {tier === 'craftingQueue' && directIngredients && (
            <>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
                {[...directIngredients.entries()].map(([ing, qty]) => {
                  const haveIng = inventory[ing] ?? 0;
                  const ok = haveIng >= qty;
                  return <span key={ing} className="text-xs" style={{ color: ok ? 'var(--accent-green)' : 'var(--accent-orange)', fontFamily: 'var(--font-mono)' }}>
                    {ok ? '✓' : '✗'} <ItemIcon item={ing} />{ing} {haveIng.toLocaleString()}/{qty.toLocaleString()}
                  </span>;
                })}
              </div>
              {missingRaw.length > 0 && (
                <button onClick={() => setShowRaw((v) => !v)} className="text-[10px] font-semibold uppercase tracking-wider mt-1"
                  style={{ color: 'var(--text-muted)' }}>
                  base materials ({missingRaw.length}) {showRaw ? '▾' : '▸'}
                </button>
              )}
              {showRaw && missingRaw.length > 0 && (
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                  {missingRaw.map(([ri, rq]) => {
                    const haveRaw = inventory[ri] ?? 0;
                    return <span key={ri} className="text-xs" style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>{ri} {haveRaw.toLocaleString()}/{rq.toLocaleString()}</span>;
                  })}
                </div>
              )}
            </>
          )}

          {/* Grow crops */}
          {tier === 'crop' && cropTime && grows && totalTime && (
            <>
              <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'var(--accent-green)' }}>
                <Clock size={10} />
                {grows} grow{grows !== 1 ? 's' : ''} · {formatDuration(totalTime)} · done {formatDoneBy(totalTime)}
              </p>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {seedsToBuy > 0
                  ? `buy ${seedsToBuy} seed${seedsToBuy !== 1 ? 's' : ''}${seedsHave > 0 ? ` (have ${seedsHave})` : ''}`
                  : `seeds stocked${seedsHave > 0 ? ` (have ${seedsHave})` : ''}`}
              </p>
            </>
          )}

          {/* Fishing locations */}
          {tier === 'fishing' && data.fishingSources.length > 0 && (
            <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'var(--accent-blue)' }}>
              <Fish size={10} />
              <span>
                {data.fishingSources.join(' · ')}
                <DropEstimate item={item} type="fishing" deficit={deficit} />
              </span>
            </p>
          )}

          {/* Explore locations */}
          {tier === 'explore' && data.exploreSources.length > 0 && (
            <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'var(--accent-purple)' }}>
              <Compass size={10} />
              <span>
                {data.exploreSources.join(' · ')}
                <DropEstimate item={item} type="explore" deficit={deficit} />
              </span>
            </p>
          )}

          {/* Mining locations */}
          {tier === 'mining' && data.miningSources.length > 0 && (
            <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'var(--accent-red)' }}>
              <Gem size={10} />
              <span>
                {data.miningSources.join(' · ')}
                <DropEstimate item={item} type="mining" deficit={deficit} />
              </span>
            </p>
          )}

          {/* Farming locations */}
          {tier === 'farming' && data.farmingSources.length > 0 && (
            <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'var(--accent-green)' }}>
              <Sprout size={10} />
              {data.farmingSources.join(' · ')} (gold crop drop)
            </p>
          )}

          {/* Temple items */}
          {isHoney && honey && (
            <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'var(--accent-yellow)' }}>
              <Landmark size={10} />
              {honey.runs} run{honey.runs !== 1 ? 's' : ''} · {honey.radishes.toLocaleString()} radishes
              {honeyGrows > 0 ? ` · ${honeyGrows} grow${honeyGrows !== 1 ? 's' : ''} (have ${honeyRadishHave.toLocaleString()})` : ' · radishes stocked'}
              {' '}· {honey.runs} day{honey.runs !== 1 ? 's' : ''}
            </p>
          )}
          {isCutlass && cutlass && (
            <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: 'var(--accent-yellow)' }}>
              <Landmark size={10} />
              {cutlass.runs} run{cutlass.runs !== 1 ? 's' : ''} · {cutlass.tribalStaff} tribal staff
              {cutlassStaffHave > 0 && ` (have ${cutlassStaffHave.toLocaleString()})`}
              {' '}· {cutlass.runs} day{cutlass.runs !== 1 ? 's' : ''}
            </p>
          )}

          {tier === 'collecting' && deficit > 0 && <SourceHintLine item={item} />}
          {deficit > 0 && <OtherLineRewardHint item={item} />}
          {usedBy && (
            <p className="text-xs mt-0.5" style={{ color: 'var(--accent-blue)' }}>
              ↳ also an ingredient for {usedBy.join(', ')} — craft this first
            </p>
          )}
        </div>

        <span className="text-sm font-semibold flex-shrink-0" style={{ fontFamily: 'var(--font-mono)', color: valueColor }}>
          {have.toLocaleString()}/{quantity.toLocaleString()}
        </span>
      </div>

      {/* Progress bar */}
      {tier !== 'directCraft' && (
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--border-default)' }}>
          <div className="h-full rounded-full transition-all" style={{ width: `${pctDisplay}%`, background: progressColor }} />
        </div>
      )}

      {openLoc && (
        <div className="mt-2">
          <ItemLocationPanel item={item} allNeededItems={allNeededItems} />
        </div>
      )}
    </div>
  );
}

// ── Base materials for the crafting queue ─────────────────────────────────────

// One combined list of the base materials every queued craft still needs,
// minus what's in inventory, biggest shortfall first.
function ShoppingList({ items, inventory }: { items: ItemData[]; inventory: Record<string, number> }) {
  const [showAll, setShowAll] = useState(false);
  const { short, stocked } = useMemo(() => baseMaterials(items, inventory), [items, inventory]);
  if (short.length === 0) return null;
  const shown = showAll ? short : short.slice(0, 10);
  return (
    <div className="px-5 py-3" style={{ background: 'var(--surface-inset)', borderBottom: '1px solid var(--border-subtle)' }}>
      <p className="text-[10px] font-semibold uppercase tracking-wider mb-1.5" style={{ color: 'var(--accent-yellow)' }}>
        Base materials to gather <span style={{ color: 'var(--text-muted)' }}>— for everything in the queue{stocked > 0 ? ` · ${stocked} already stocked` : ''}</span>
      </p>
      <div className="space-y-1">
        {shown.map(({ item, total, have, shortfall }) => {
          const hint = gatherHint(item, shortfall);
          return (
            <div key={item} className="flex items-baseline gap-2 text-xs">
              <span className="font-medium" style={{ color: 'var(--text-primary)', minWidth: 0 }}><ItemIcon item={item} />{item}</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-orange)' }}>
                {have.toLocaleString()}/{total.toLocaleString()}
              </span>
              {hint && <span className="truncate" style={{ color: 'var(--text-muted)' }}>{hint}</span>}
            </div>
          );
        })}
      </div>
      {short.length > 10 && (
        <button onClick={() => setShowAll((v) => !v)} className="text-[11px] mt-1.5" style={{ color: 'var(--accent-yellow)' }}>
          {showAll ? 'show fewer' : `show all ${short.length}`}
        </button>
      )}
    </div>
  );
}

// ── Still collecting ──────────────────────────────────────────────────────────

// Where to get an item with no drop location: a captured Borgen price first,
// then the best other source (pet loot, locksmith, shop, quest reward…).
function SourceHintLine({ item }: { item: string }) {
  const borgenShops = useStore((s) => s.borgenShops);
  const offer = borgenOffers(item, borgenShops)[0];
  const hint = offer
    ? `${offer.shop} · ${offer.price.toLocaleString()} ${offer.currency}${offer.outdated ? ' (restocked since)' : ''}`
    : sourceHint(item);
  return (
    <p className="text-xs mt-0.5 flex items-center gap-1" style={{ color: hint ? 'var(--accent-orange)' : 'var(--text-muted)' }}>
      <Store size={10} style={{ flexShrink: 0 }} />
      {hint ?? 'No known source yet'}
    </p>
  );
}

const COLLECTING_GROUPS: { tier: Tier; label: string; noun?: string }[] = [
  { tier: 'fishing', label: 'Fishing', noun: 'fishing' },
  { tier: 'explore', label: 'Exploring', noun: 'explore' },
  { tier: 'mining', label: 'Mining', noun: 'mining' },
  { tier: 'farming', label: 'Farming' },
  { tier: 'temple', label: 'Temple' },
  { tier: 'collecting', label: 'Other sources' },
];

// "Still collecting", grouped by how you get each item, easiest first
// (fewest expected attempts for the remaining amount).
function CollectingTier({ items, inventory, isOpen, onToggle, allNeededItems, inventoryMax }: {
  items: ItemData[];
  inventory: Record<string, number>;
  isOpen: (item: string) => boolean;
  onToggle: (item: string) => void;
  allNeededItems: string[];
  inventoryMax: number;
}) {
  if (items.length === 0) return null;
  const groups = COLLECTING_GROUPS
    .map(({ tier, label, noun }) => {
      const effort = (d: ItemData) => (noun ? bestDrop(d.item, noun, d.deficit)?.attempts : undefined) ?? Infinity;
      const list = items.filter((d) => collectingTier(d) === tier)
        .sort((a, b) => effort(a) - effort(b) || a.item.localeCompare(b.item));
      return { tier, label, list };
    })
    .filter((g) => g.list.length > 0);
  return (
    <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
      <TierHeader label="Still collecting" hint={`— ${items.length} item${items.length !== 1 ? 's' : ''}`} accent="orange" icon={<span style={{ fontSize: 11 }}>⚔</span>} />
      {groups.map(({ tier, label, list }) => (
        <div key={tier}>
          {groups.length > 1 && (
            <p className="px-5 pt-2 text-[10px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              {label} · {list.length}
            </p>
          )}
          {list.map((d) => (
            <TierItemRow key={d.item} data={d} inventory={inventory} tier={tier}
              openLoc={isOpen(d.item)} onToggleLoc={() => onToggle(d.item)}
              allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
          ))}
        </div>
      ))}
    </div>
  );
}

// ── Aggregate summary panel ───────────────────────────────────────────────────

function SummaryPanel({
  questsWithStatus, inventory, cropTimes, plotCount, allNeededItems, inventoryMax,
}: {
  questsWithStatus: { quest: Quest; status: string }[];
  inventory: Record<string, number>;
  cropTimes: { item: string; growMinutes: number }[];
  plotCount: number;
  allNeededItems: string[];
  inventoryMax: number;
}) {
  const [openLocations, setOpenLocations] = useState<Set<string>>(new Set());
  const toggleLoc = (item: string) => setOpenLocations(prev => {
    const next = new Set(prev);
    if (next.has(item)) next.delete(item); else next.add(item);
    return next;
  });

  const tiers = useMemo(() => itemTiers(
    [...remainingNeeds(questsWithStatus)].map(([item, quantity]) =>
      getItemTierData(item, quantity, inventory, cropTimes, plotCount)),
  ), [questsWithStatus, inventory, cropTimes, plotCount]);

  const totalNeeded = tiers.directCraft.length + tiers.rawCraft.length + tiers.craftingQueue.length + tiers.crops.length + tiers.collecting.length;

  if (totalNeeded === 0 && tiers.done.length > 0) {
    return (
      <div className="rounded-xl px-5 py-8 text-center" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}>
        <CheckCircle2 size={24} className="mx-auto mb-2" style={{ color: 'var(--accent-green)' }} />
        <p className="text-sm font-semibold" style={{ color: 'var(--accent-green)' }}>All Tower items stocked!</p>
      </div>
    );
  }

  return (
    <CraftContext.Provider value={{ usedBy: tiers.usedBy, perQuest: false }}>
    <div className="rounded-xl overflow-hidden" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}>
      {tiers.directCraft.length > 0 && (
        <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <TierHeader label="Craft now" hint="— ingredients ready" accent="blue" icon={<Hammer size={11} />} />
          {tiers.directCraft.map(d => (
            <TierItemRow key={d.item} data={d} inventory={inventory} tier="directCraft"
              openLoc={openLocations.has(d.item)} onToggleLoc={() => toggleLoc(d.item)}
              allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
          ))}
        </div>
      )}
      {tiers.rawCraft.length > 0 && (
        <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <TierHeader label="Craft with prep" hint="— base materials ready" accent="purple" icon={<Hammer size={11} />} />
          {tiers.rawCraft.map(d => (
            <TierItemRow key={d.item} data={d} inventory={inventory} tier="rawCraft"
              openLoc={openLocations.has(d.item)} onToggleLoc={() => toggleLoc(d.item)}
              allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
          ))}
        </div>
      )}
      {tiers.craftingQueue.length > 0 && (
        <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <TierHeader label="Crafting queue" hint="— collecting ingredients" accent="yellow" icon={<Hammer size={11} />} />
          <ShoppingList items={tiers.craftingQueue} inventory={inventory} />
          {tiers.craftingQueue.map(d => (
            <TierItemRow key={d.item} data={d} inventory={inventory} tier="craftingQueue"
              openLoc={openLocations.has(d.item)} onToggleLoc={() => toggleLoc(d.item)}
              allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
          ))}
        </div>
      )}
      {tiers.crops.length > 0 && (
        <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
          <TierHeader label="Grow crops" accent="green" icon={<Sprout size={11} />} />
          {tiers.crops.map(d => (
            <TierItemRow key={d.item} data={d} inventory={inventory} tier="crop"
              openLoc={openLocations.has(d.item)} onToggleLoc={() => toggleLoc(d.item)}
              allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
          ))}
        </div>
      )}
      {tiers.collecting.length > 0 && (
        <CollectingTier items={tiers.collecting} inventory={inventory}
          isOpen={(item) => openLocations.has(item)} onToggle={toggleLoc}
          allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
      )}
      {tiers.done.length > 0 && (
        <div className="px-5 py-2.5 flex flex-wrap gap-x-4 gap-y-0.5"
          style={{ background: 'var(--accent-green-bg)' }}>
          <span className="text-[10px] font-semibold uppercase tracking-wider w-full" style={{ color: 'var(--accent-green)', opacity: 0.7 }}>stocked</span>
          {tiers.done.map(({ item, quantity, have }) => (
            <span key={item} className="text-xs inline-flex items-center gap-1" style={{ color: 'var(--accent-green)', fontFamily: 'var(--font-mono)' }}>
              ✓ <ItemIcon item={item} />{item} ×{quantity.toLocaleString()}
              {have >= inventoryMax && (
                <span className="text-[9px] font-bold px-1 py-0.5 rounded" style={{ background: 'var(--accent-orange-bg)', color: 'var(--accent-orange)', border: '1px solid var(--accent-orange-border)' }}>AT CAP</span>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
    </CraftContext.Provider>
  );
}

// ── Gathering panel ───────────────────────────────────────────────────────────

function GatheringPanel({
  questsWithStatus, inventory, allNeededItems,
}: {
  questsWithStatus: { quest: Quest; status: string }[];
  inventory: Record<string, number>;
  allNeededItems: string[];
}) {
  const [openLocations, setOpenLocations] = useState<Set<string>>(new Set());
  const toggleLoc = (item: string) => setOpenLocations(prev => {
    const next = new Set(prev);
    if (next.has(item)) next.delete(item); else next.add(item);
    return next;
  });

  const groups = useMemo(() => locationGroups(questsWithStatus, inventory), [questsWithStatus, inventory]);

  if (groups.length === 0) {
    return (
      <div className="rounded-xl px-5 py-8 text-center" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}>
        <CheckCircle2 size={24} className="mx-auto mb-2" style={{ color: 'var(--accent-green)' }} />
        <p className="text-sm font-semibold" style={{ color: 'var(--accent-green)' }}>All fishing & explore items stocked!</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {groups.map(({ name, type, items }) => {
        const accent = type === 'fishing' ? 'blue' : type === 'mining' ? 'red' : 'purple';
        return (
          <div key={name} className="rounded-xl overflow-hidden" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}>
            <TierHeader
              label={name}
              hint={`— ${items.length} item${items.length !== 1 ? 's' : ''}`}
              accent={accent}
              icon={type === 'fishing' ? <Fish size={11} /> : type === 'mining' ? <Gem size={11} /> : <Compass size={11} />}
            />
            {items.map(({ item, quantity, have, rate }) => (
              <div key={item} className="px-5 py-2.5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                <div className="flex items-center justify-between gap-3 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>
                    {rate && (
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }} title="buddy.farm average drop rate here">
                        {formatRate(rate)} · ~{Math.ceil((quantity - have) * rate).toLocaleString()} {ATTEMPT_NOUN[type] ?? 'attempts'}
                      </span>
                    )}
                    <button onClick={() => toggleLoc(item)} className="p-0.5 rounded"
                      style={{ color: openLocations.has(item) ? 'var(--accent-purple)' : 'var(--text-muted)' }}
                      aria-label="Show all locations">
                      <MapPin size={11} />
                    </button>
                  </div>
                  <span className="text-sm font-semibold flex-shrink-0"
                    style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-orange)' }}>
                    {have.toLocaleString()}/{quantity.toLocaleString()}
                  </span>
                </div>
                <OtherLineRewardHint item={item} className="-mt-1 mb-1.5" />
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--border-default)' }}>
                  <div className="h-full rounded-full"
                    style={{ width: `${Math.round(Math.min(1, have / quantity) * 100)}%`, background: `var(--accent-${accent})` }} />
                </div>
                {openLocations.has(item) && (
                  <div className="mt-2">
                    <ItemLocationPanel item={item} allNeededItems={allNeededItems} />
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ── Quest section ─────────────────────────────────────────────────────────────

function QuestSection({
  quest, status, inventory, plotCount, cropTimes, allNeededItems, setQuestStatus, inventoryMax,
}: {
  quest: Quest;
  status: string;
  inventory: Record<string, number>;
  plotCount: number;
  cropTimes: { item: string; growMinutes: number }[];
  allNeededItems: string[];
  setQuestStatus: (id: string, s: 'completed') => void;
  inventoryMax: number;
}) {
  const [open, setOpen] = useState(status === 'active');
  const [openLocations, setOpenLocations] = useState<Set<string>>(new Set());
  const { player, questStatuses, towerLevel } = useStore();

  // Chain links to other questlines (links within this questline are just its order)
  const prereq = getPrereq(quest);
  const crossPrereq = prereq && prereq.questline !== quest.questline && status !== 'completed' &&
    getQuestStatus(prereq, player, questStatuses, towerLevel) !== 'completed' ? prereq : undefined;
  const crossUnlocks = getUnlocks(quest).filter((q) => q.questline !== quest.questline);
  const needsTower = (quest.towerLv ?? 0) > towerLevel ? quest.towerLv : undefined;
  const questTitle = splitQuestNumber(quest.name);

  const toggleLocation = (item: string) => {
    setOpenLocations(prev => {
      const next = new Set(prev);
      if (next.has(item)) next.delete(item); else next.add(item);
      return next;
    });
  };

  const items = useMemo(() => parseItems(quest.itemsRequired), [quest.itemsRequired]);
  const rewards = useMemo(() => parseItems(quest.rewardItems), [quest.rewardItems]);
  const neededElsewhere = useMemo(
    () => new Set(allNeededItems.filter(i => rewards.some(r => r.item === i))),
    [allNeededItems, rewards]
  );

  const { tiers, canComplete, stockedCount, usedBy } = useMemo(() => {
    const all = items.map(({ item, quantity }) => getItemTierData(item, quantity, inventory, cropTimes, plotCount));
    const tiers = itemTiers(all);
    return {
      tiers,
      usedBy: tiers.usedBy,
      canComplete: tiers.done.length === all.length && all.length > 0,
      stockedCount: tiers.done.length,
    };
  }, [items, inventory, cropTimes, plotCount]);

  const statusStyle: Record<string, { color: string; label: string }> = {
    active:    { color: 'var(--accent-orange)', label: 'In Progress' },
    completed: { color: 'var(--accent-green)',  label: 'Complete' },
    available: { color: 'var(--accent-yellow)', label: 'Available' },
    locked:    { color: 'var(--text-muted)',    label: 'Locked' },
  };
  const { color: statusColor, label: statusLabel } = statusStyle[status] ?? { color: 'var(--accent-purple)', label: 'Upcoming' };

  return (
    <CraftContext.Provider value={{ usedBy, perQuest: true }}>
    <div className="rounded-xl overflow-hidden" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}>
      {/* Accordion header */}
      <button
        className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-slate-700/10"
        onClick={() => setOpen(v => !v)}
      >
        <div className="flex items-center gap-3 min-w-0">
          {status === 'completed' ? (
            <CheckCircle2 size={15} style={{ color: 'var(--accent-green)', flexShrink: 0 }} />
          ) : status === 'locked' ? (
            <Lock size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          ) : (
            <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: statusColor }} />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold flex min-w-0 gap-1" style={{ fontFamily: 'var(--font-display)', color: 'var(--text-primary)' }}
              title={questTitle.number ? `${questTitle.title} ${questTitle.number}` : questTitle.title}>
              <span className="truncate">{questTitle.title}</span>
              {questTitle.number && <span className="flex-shrink-0">{questTitle.number}</span>}
            </p>
            {items.length > 0 && (
              <p className="text-xs" style={{ color: canComplete ? 'var(--accent-green)' : 'var(--text-muted)' }}>
                {canComplete ? '✓ all items ready' : `${stockedCount}/${items.length} items ready`}
                {tiers.directCraft.length > 0 && ` · ${tiers.directCraft.length} craft now`}
                {tiers.rawCraft.length > 0 && ` · ${tiers.rawCraft.length} craft with prep`}
                {/* Pre-stocked hint for future quests */}
                {(status === 'locked' || status === 'available') && stockedCount > 0 && !canComplete && (
                  <span style={{ color: 'var(--accent-blue)' }}> · {stockedCount} pre-stocked</span>
                )}
              </p>
            )}
            {(needsTower || crossPrereq || crossUnlocks.length > 0) && (
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                {[
                  needsTower && `🗼 Needs Tower ${needsTower} (you're at ${towerLevel})`,
                  crossPrereq && `⛓️ Unlocks after ${chainLabel(crossPrereq, quest.questline)}`,
                  crossUnlocks.length > 0 && `⛓️ Leads to ${crossUnlocks.map((q) => chainLabel(q, quest.questline)).join(', ')}`,
                ].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <span className="text-[11px] font-semibold" style={{ color: statusColor }}>{statusLabel}</span>
          <ChevronDown size={14} style={{ color: 'var(--text-muted)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }} />
        </div>
      </button>

      {/* Accordion body */}
      {open && (
        <div style={{ borderTop: '1px solid var(--border-subtle)' }}>
          {items.length === 0 ? (
            <p className="px-5 py-4 text-sm" style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
              No items required — talk to the NPC to complete this quest.
            </p>
          ) : (
            <>
              {/* Turn in now banner */}
              {canComplete && (
                <div className="px-5 py-2 flex items-center gap-2"
                  style={{ background: 'var(--accent-green-bg)', borderBottom: '1px solid var(--accent-green-border)' }}>
                  <CheckCircle2 size={13} style={{ color: 'var(--accent-green)' }} />
                  <span className="text-xs font-semibold" style={{ color: 'var(--accent-green)' }}>
                    All items stocked — ready to turn in!
                  </span>
                </div>
              )}

              {/* Craft now (blue) */}
              {tiers.directCraft.length > 0 && (
                <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <TierHeader label="Craft now" hint="— ingredients ready" accent="blue" icon={<Hammer size={11} />} />
                  {tiers.directCraft.map(d => (
                    <TierItemRow key={d.item} data={d} inventory={inventory} tier="directCraft"
                      openLoc={openLocations.has(d.item)} onToggleLoc={() => toggleLocation(d.item)}
                      allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
                  ))}
                </div>
              )}

              {/* Craft with prep (purple) */}
              {tiers.rawCraft.length > 0 && (
                <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <TierHeader label="Craft with prep" hint="— base materials ready" accent="purple" icon={<Hammer size={11} />} />
                  {tiers.rawCraft.map(d => (
                    <TierItemRow key={d.item} data={d} inventory={inventory} tier="rawCraft"
                      openLoc={openLocations.has(d.item)} onToggleLoc={() => toggleLocation(d.item)}
                      allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
                  ))}
                </div>
              )}

              {/* Crafting queue (yellow) */}
              {tiers.craftingQueue.length > 0 && (
                <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <TierHeader label="Crafting queue" hint="— collecting ingredients" accent="yellow" icon={<Hammer size={11} />} />
                  <ShoppingList items={tiers.craftingQueue} inventory={inventory} />
                  {tiers.craftingQueue.map(d => (
                    <TierItemRow key={d.item} data={d} inventory={inventory} tier="craftingQueue"
                      openLoc={openLocations.has(d.item)} onToggleLoc={() => toggleLocation(d.item)}
                      allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
                  ))}
                </div>
              )}

              {/* Grow crops (green) */}
              {tiers.crops.length > 0 && (
                <div style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <TierHeader label="Grow crops" accent="green" icon={<Sprout size={11} />} />
                  {tiers.crops.map(d => (
                    <TierItemRow key={d.item} data={d} inventory={inventory} tier="crop"
                      openLoc={openLocations.has(d.item)} onToggleLoc={() => toggleLocation(d.item)}
                      allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
                  ))}
                </div>
              )}

              {/* Still collecting (orange — temple + other) */}
              {tiers.collecting.length > 0 && (
                <CollectingTier items={tiers.collecting} inventory={inventory}
                  isOpen={(item) => openLocations.has(item)} onToggle={toggleLocation}
                  allNeededItems={allNeededItems} inventoryMax={inventoryMax} />
              )}

              {/* Stocked items — compact strip */}
              {tiers.done.length > 0 && (
                <div className="px-5 py-2.5 flex flex-wrap gap-x-4 gap-y-0.5"
                  style={{ borderBottom: '1px solid var(--border-subtle)', background: 'var(--accent-green-bg)' }}>
                  {tiers.done.map(({ item, quantity, have }) => (
                    <span key={item} className="text-xs inline-flex items-center gap-1" style={{ color: 'var(--accent-green)', fontFamily: 'var(--font-mono)' }}>
                      ✓ <ItemIcon item={item} />{item} ×{quantity.toLocaleString()}
                      {have >= inventoryMax && (
                        <span className="text-[9px] font-bold px-1 py-0.5 rounded" style={{ background: 'var(--accent-orange-bg)', color: 'var(--accent-orange)', border: '1px solid var(--accent-orange-border)' }}>AT CAP</span>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Rewards */}
          {rewards.length > 0 && (
            <div className="px-5 py-2.5" style={{ borderBottom: '1px solid var(--border-subtle)' }}>
              <p className="text-[10px] font-semibold uppercase tracking-wider mb-1.5 flex items-center gap-1" style={{ color: 'var(--accent-purple)', opacity: 0.8 }}>
                <Gift size={10} /> rewards
              </p>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {rewards.map(({ item, quantity }) => (
                  <span key={item} className="text-xs inline-flex items-center gap-1" style={{ color: 'var(--accent-purple)', fontFamily: 'var(--font-mono)' }}>
                    {quantity.toLocaleString()}x <ItemIcon item={item} />{item}
                    {neededElsewhere.has(item) && (
                      <span className="text-[9px] font-bold px-1 py-0.5 rounded" style={{ background: 'var(--accent-purple-bg)', color: 'var(--accent-purple)', border: '1px solid var(--accent-purple-border)' }}>
                        needed elsewhere
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          )}

          {(status === 'active' || status === 'available') && (
            <div className="px-5 py-3">
              <button
                onClick={() => setQuestStatus(quest.id, 'completed')}
                className="text-xs font-medium rounded-lg px-3 py-1.5 transition-colors"
                style={
                  canComplete
                    ? { background: 'var(--accent-green-bg)', color: 'var(--accent-green)', border: '1px solid var(--accent-green-border)' }
                    : { background: 'var(--surface-inset)', color: 'var(--text-secondary)', border: '1px solid var(--border-default)' }
                }
              >
                {canComplete ? '✓ Mark Complete' : 'Mark Complete'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
    </CraftContext.Provider>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

type FocusSubTab = 'summary' | 'quests' | 'gathering' | 'craftworks';

export function QuestFocusPage() {
  const { inventory, cropTimes, plotCount, player, questStatuses, setQuestStatus, trackedQuestline, setTrackedQuestline, inventoryMax, towerLevel } = useStore();
  const [filter, setFilter] = useState<QuestFilter>('active');
  const [focusSubTab, setFocusSubTab] = useState<FocusSubTab>('summary');

  // Questlines with an active quest, no-bottleneck lines first (see rankFocusQuestlines)
  const activeQuestlineNames = useMemo(
    () => rankFocusQuestlines({ player, questStatuses, towerLevel, trackedQuestline, inventory, cropTimes, inventoryMax }),
    [player, questStatuses, towerLevel, trackedQuestline, inventory, cropTimes, inventoryMax],
  );

  // Rewards from the not-yet-completed quests of every other active questline
  const otherRewards = useMemo(
    () => otherLineRewards({ player, questStatuses, towerLevel, trackedQuestline }),
    [trackedQuestline, player, questStatuses, towerLevel],
  );

  const quests = useMemo(
    () =>
      allQuests
        .filter(q => q.questline === trackedQuestline)
        .sort((a, b) => compareQuests(a.name, b.name)),
    [trackedQuestline]
  );

  const questsWithStatus = useMemo(
    () => quests.map(q => ({ quest: q, status: getQuestStatus(q, player, questStatuses, towerLevel) })),
    [quests, player, questStatuses, towerLevel]
  );

  // Where this questline sits in the wider unlock chain
  const { startsAfter, leadsTo } = useMemo(() => {
    const inLine = new Set(quests.map((q) => q.id));
    const before = quests.map(getPrereq).find((p) => p && !inLine.has(p.id));
    const after = new Set<string>();
    for (const q of quests) for (const u of getUnlocks(q)) if (!inLine.has(u.id)) after.add(u.questline || u.name);
    return { startsAfter: before, leadsTo: [...after] };
  }, [quests]);

  // What's holding back the next quest in this line that isn't active yet
  const blockedNext = useMemo(
    () => nextBlocked(quests, { player, questStatuses, towerLevel }, trackedQuestline),
    [quests, player, questStatuses, towerLevel, trackedQuestline],
  );

  // Share of the remaining quests' items already gathered
  const gatheredPct = useMemo(() => itemsGatheredPct(questsWithStatus, inventory), [questsWithStatus, inventory]);

  // Items in the next unfinished quest that need more than the inventory can hold
  const overCap = useMemo(() => overCapItems(questsWithStatus, inventoryMax), [questsWithStatus, inventoryMax]);

  const completedCount = questsWithStatus.filter(({ status }) => status === 'completed').length;
  const activeCount    = questsWithStatus.filter(({ status }) => status === 'active').length;
  const upcomingCount  = questsWithStatus.filter(({ status }) => status !== 'completed' && status !== 'active').length;
  const progress = Math.round((completedCount / quests.length) * 100);

  const allNeededItems = useMemo(() => [...remainingNeeds(questsWithStatus).keys()], [questsWithStatus]);

  const activeQuestsForCraftworks = useMemo(
    () => questsWithStatus.filter(({ status }) => status === 'active').map(({ quest }) => quest),
    [questsWithStatus]
  );
  const upcomingQuestsForCraftworks = useMemo(
    () =>
      questsWithStatus
        .filter(({ status }) => status !== 'completed' && status !== 'active')
        .map(({ quest }) => quest),
    [questsWithStatus]
  );

  const bottlenecks = useMemo(
    () => focusBottlenecks(questsWithStatus, inventory, cropTimes, towerLevel),
    [questsWithStatus, inventory, cropTimes, towerLevel],
  );

  const sortedFiltered = useMemo(() => filterQuests(questsWithStatus, filter, inventory), [questsWithStatus, filter, inventory]);

  return (
    <OtherLineRewardsContext.Provider value={otherRewards}>
    <div className="space-y-4">
      {/* Header card */}
      <div className="rounded-xl p-5" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}>
        <div className="flex items-start justify-between gap-4 mb-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 mb-1">
              <Building2 size={18} style={{ color: 'var(--accent-yellow)', flexShrink: 0 }} />
              <select
                value={trackedQuestline}
                onChange={(e) => { setTrackedQuestline(e.target.value); setFilter('active'); setFocusSubTab('summary'); }}
                className="flex-1 min-w-0 text-xl font-bold rounded-lg px-2 py-0.5 focus:outline-none"
                style={{
                  fontFamily: 'var(--font-display)',
                  color: 'var(--text-primary)',
                  background: 'var(--surface-inset)',
                  border: '1px solid var(--border-default)',
                  maxWidth: '100%',
                }}
              >
                {activeQuestlineNames.map(({ name, questsUntilBottleneck, blockedByInventory }) => (
                  <option key={name} value={name}>
                    {blockedByInventory
                      ? `${name} (blocked by inventory)`
                      : questsUntilBottleneck === null
                        ? name
                        : questsUntilBottleneck === 0
                          ? `${name} (at bottleneck)`
                          : `${name} (${questsUntilBottleneck} quest${questsUntilBottleneck !== 1 ? 's' : ''} until bottleneck)`}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {completedCount} of {quests.length} quests completed
              {gatheredPct !== null && completedCount < quests.length && (
                <> · <span style={{ color: 'var(--text-secondary)' }}>{gatheredPct}% of items gathered</span></>
              )}
            </p>
            {overCap && (
              <p className="text-xs mt-1 flex items-start gap-1" style={{ color: 'var(--accent-red)' }}>
                <AlertTriangle size={12} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  {overCap.quest} needs more than your inventory cap ({inventoryMax.toLocaleString()}):{' '}
                  {overCap.items.map(({ item, quantity }) => `${item} ${quantity.toLocaleString()}`).join(' · ')}
                  <span style={{ color: 'var(--text-muted)' }}> — you'll need more inventory slots (update "Current slots" in Settings once you have them)</span>
                </span>
              </p>
            )}
            {(startsAfter || leadsTo.length > 0) && (
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                {startsAfter && <>⛓️ Starts after {chainLabel(startsAfter, trackedQuestline)}</>}
                {startsAfter && leadsTo.length > 0 && ' · '}
                {leadsTo.length > 0 && <>Leads to <span style={{ color: 'var(--accent-purple)' }}>{leadsTo.join(', ')}</span></>}
              </p>
            )}
            {blockedNext && (
              <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
                🔓 To open {blockedNext.quest.name}: <span style={{ color: 'var(--accent-purple)' }}>{blockedNext.steps.join(' · ')}</span>
              </p>
            )}
          </div>
          <span className="text-2xl font-bold flex-shrink-0"
            style={{ fontFamily: 'var(--font-mono)', color: progress === 100 ? 'var(--accent-green)' : 'var(--accent-yellow)' }}>
            {progress}%
          </span>
        </div>
        <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--border-default)' }}>
          <div className="h-full rounded-full transition-all"
            style={{ width: `${progress}%`, background: progress === 100 ? 'var(--accent-green)' : 'var(--accent-yellow)' }} />
        </div>
      </div>

      {/* Sub-tabs: Summary / Quests */}
      <div className="flex gap-1 p-1 rounded-lg"
        style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)', width: 'fit-content' }}>
        {([
          { id: 'summary',    label: 'Summary' },
          { id: 'quests',     label: 'Quests' },
          { id: 'gathering',  label: 'Fishing & Explore' },
          { id: 'craftworks', label: 'Craftworks' },
        ] as const).map(({ id, label }) => (
          <button key={id} onClick={() => setFocusSubTab(id)}
            className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap"
            style={
              focusSubTab === id
                ? { background: 'var(--accent-purple)', color: '#fff', fontFamily: 'var(--font-body)' }
                : { color: 'var(--text-muted)', fontFamily: 'var(--font-body)' }
            }
          >
            {label}
          </button>
        ))}
      </div>

      {/* Summary sub-tab — aggregate resource view */}
      {focusSubTab === 'summary' && (
        <>
          <BottleneckPanel entries={bottlenecks} hint="— entire questline" />
          <SummaryPanel
            questsWithStatus={questsWithStatus}
            inventory={inventory}
            cropTimes={cropTimes}
            plotCount={plotCount}
            allNeededItems={allNeededItems}
            inventoryMax={inventoryMax}
          />
        </>
      )}

      {/* Gathering sub-tab — fishing & explore items */}
      {focusSubTab === 'gathering' && (
        <GatheringPanel
          questsWithStatus={questsWithStatus}
          inventory={inventory}
          allNeededItems={allNeededItems}
        />
      )}

      {/* Craftworks sub-tab */}
      {focusSubTab === 'craftworks' && (
        activeQuestsForCraftworks.length === 0 && upcomingQuestsForCraftworks.length === 0 ? (
          <div className="rounded-xl px-5 py-8 text-center" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>All quests in this questline are complete — nothing left to craft.</p>
          </div>
        ) : (
          <CraftworksSuggestions quests={activeQuestsForCraftworks} nextUpQuests={upcomingQuestsForCraftworks} questlineOnly />
        )
      )}

      {/* Quests sub-tab — filter pills + accordions */}
      {focusSubTab === 'quests' && (
        <>
          {/* Filter pills */}
          <div className="flex gap-1 p-1 rounded-lg"
            style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)', width: 'fit-content' }}>
            {([
              { id: 'active',     label: `Active (${activeCount})` },
              { id: 'upcoming',   label: `Upcoming (${upcomingCount})` },
              { id: 'completed',  label: `Done (${completedCount})` },
            ] as const).map(({ id, label }) => (
              <button key={id} onClick={() => setFilter(id)}
                className="px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap"
                style={
                  filter === id
                    ? { background: 'var(--accent-purple)', color: '#fff', fontFamily: 'var(--font-body)' }
                    : { color: 'var(--text-muted)', fontFamily: 'var(--font-body)' }
                }
              >
                {label}
              </button>
            ))}
          </div>

          {/* Quest accordions */}
          <div className="space-y-2">
            {sortedFiltered.map(({ quest, status }) => (
              <QuestSection
                key={quest.id}
                quest={quest}
                status={status}
                inventory={inventory}
                plotCount={plotCount}
                cropTimes={cropTimes}
                allNeededItems={allNeededItems}
                setQuestStatus={setQuestStatus}
                inventoryMax={inventoryMax}
              />
            ))}
            {sortedFiltered.length === 0 && (
              <p className="text-sm text-center py-8" style={{ color: 'var(--text-muted)' }}>
                No quests match this filter.
              </p>
            )}
          </div>
        </>
      )}
    </div>
    </OtherLineRewardsContext.Provider>
  );
}

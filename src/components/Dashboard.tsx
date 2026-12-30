import { useMemo } from 'react';
import { CheckCircle2, Hammer, Sprout, Zap, Clock, ChefHat, Gift, Fish, Users, LockOpen, Building2, Link2, Gem } from 'lucide-react';
import { useStore } from '../store';
import { useNow } from '../hooks/useNow';
import { formatDuration } from '../utils';
import { BottleneckPanel } from './BottleneckPanel';
import { getUnlockSuggestions } from '../questUnlocks';
import { ItemIcon } from './ItemIcon';
import { upcomingTowerMasteries, upcomingPassiveTowerMasteries } from '../towerMastery';
import { craftingCropNeeds } from '../craftingCrops';
import { buildRecipeMap } from '../recipeMap';
import {
  forQuests, questsNeeding, doNowNeeds, craftNeeds, craftGrowQuests, cookingHints, helpRequestHints,
} from '../dashboardNeeds';
import type { Quest } from '../types';

const TOWER_MASTERY_FLOORS = 5;
const PASSIVE_TOWER_MASTERIES = 5;

interface Props {
  activeQuests: Quest[];
  nextUpQuests: Quest[];
}

export function Dashboard({ activeQuests, nextUpQuests }: Props) {
  const { inventory, cropTimes, plotCount, inventoryMax, craftingRecipes, player, questStatuses, towerLevel, masteryLevels, masteryProgress } = useStore();
  const now = useNow();

  const recipeMap = useMemo(() => buildRecipeMap(craftingRecipes), [craftingRecipes]);

  const { readyToTurnIn, craftNowItems, cropItems, bottlenecks, goldFishNeeds } = useMemo(
    () => doNowNeeds(activeQuests, nextUpQuests, { inventory, cropTimes, plotCount, inventoryMax, recipeMap, towerLevel }),
    [activeQuests, nextUpQuests, inventory, cropTimes, plotCount, inventoryMax, recipeMap, towerLevel],
  );

  const hasDoNow = readyToTurnIn.length > 0 || craftNowItems.length > 0;

  const cookingHintList = useMemo(() => cookingHints(player, inventory, inventoryMax), [player, inventory, inventoryMax]);

  const helpRequestHintList = useMemo(() => helpRequestHints(player, inventory, inventoryMax), [player, inventory, inventoryMax]);

  // Same two tiers as Bottlenecks: active quests, then the next-up quest per questline
  const craftingCrops = useMemo(
    () => craftingCropNeeds(activeQuests, nextUpQuests, inventory, cropTimes, plotCount, recipeMap),
    [activeQuests, nextUpQuests, inventory, cropTimes, plotCount, recipeMap],
  );

  const craftItems = useMemo(
    () => craftNeeds(activeQuests, nextUpQuests, { inventory, cropTimes, inventoryMax, recipeMap }, false),
    [activeQuests, nextUpQuests, inventory, inventoryMax, recipeMap, cropTimes],
  );

  // Meals/cooking recipes needed for active/next-up quests
  const cookNowItems = useMemo(
    () => craftNeeds(activeQuests, nextUpQuests, { inventory, cropTimes, inventoryMax, recipeMap }, true),
    [activeQuests, nextUpQuests, inventory, cropTimes, inventoryMax, recipeMap],
  );

  // Active quests that are only held up by things you can craft or grow
  const craftGrowList = useMemo(
    () => craftGrowQuests(activeQuests, { inventory, cropTimes, plotCount, inventoryMax, recipeMap }),
    [activeQuests, inventory, recipeMap, cropTimes, plotCount, inventoryMax],
  );

  const unlockSuggestions = useMemo(
    () => getUnlockSuggestions({ player, questStatuses, towerLevel }),
    [player, questStatuses, towerLevel],
  );

  // Next few floors' unfinished item masteries
  const towerMasteries = useMemo(() => {
    const all = upcomingTowerMasteries({ towerLevel, masteryLevels, masteryProgress });
    const floors = [...new Set(all.map((m) => m.level))].slice(0, TOWER_MASTERY_FLOORS);
    return { shown: all.filter((m) => floors.includes(m.level)), total: all.length, floors };
  }, [towerLevel, masteryLevels, masteryProgress]);

  // Next few passive ones (made from Wood, Nails, Iron…) beyond the floors shown above,
  // so a Craftworks line can work on them before you get there
  const passiveTowerMasteries = useMemo(
    () => upcomingPassiveTowerMasteries(
      { towerLevel, masteryLevels, masteryProgress },
      PASSIVE_TOWER_MASTERIES,
      (m) => towerMasteries.floors.includes(m.level),
    ),
    [towerLevel, masteryLevels, masteryProgress, towerMasteries],
  );

  const growDoneLabel = (totalMinutes: number) => {
    const finishAt = new Date(now + totalMinutes * 60 * 1000);
    const finishStr = finishAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const isToday = finishAt.toDateString() === new Date(now).toDateString();
    return isToday ? `done by ${finishStr}` : `done in ${formatDuration(totalMinutes)}`;
  };

  return (
    <div className="space-y-4">
      {/* Unlock more quests */}
      {unlockSuggestions.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-purple-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-purple-bg)', borderBottom: '1px solid var(--accent-purple-border)' }}>
            <LockOpen size={13} style={{ color: 'var(--accent-purple)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-purple)' }}>Unlock more quests</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {unlockSuggestions.map((s) => {
              const fromLine = s.kind === 'quest' ? s.quest.questline : '';
              const shown = s.quests.slice(0, 3).map((q) => (q.questline && q.questline !== fromLine && s.kind === 'quest' ? `${q.name} (${q.questline})` : q.name));
              const more = s.quests.length - shown.length;
              return (
                <div key={s.kind === 'tower' ? 'tower' : s.quest.id} className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    {s.kind === 'tower'
                      ? <Building2 size={12} style={{ color: 'var(--accent-purple)', flexShrink: 0 }} />
                      : <Link2 size={12} style={{ color: 'var(--accent-purple)', flexShrink: 0 }} />}
                    <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                      {s.kind === 'tower' ? `Climb to Tower ${s.level}` : `Finish ${s.quest.name}`}
                    </span>
                    <span className="text-xs ml-auto flex-shrink-0" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-purple)' }}>
                      +{s.quests.length} quest{s.quests.length !== 1 ? 's' : ''}
                      {s.kind === 'tower' && ` · ${s.floorsAway} floor${s.floorsAway !== 1 ? 's' : ''} away`}
                    </span>
                  </div>
                  <p className="text-xs mt-0.5 ml-5" style={{ color: 'var(--text-muted)' }}>
                    Opens {shown.join(', ')}{more > 0 && ` +${more} more`}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tower mastery requirements */}
      {towerMasteries.shown.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-orange-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-orange-bg)', borderBottom: '1px solid var(--accent-orange-border)' }}>
            <Gem size={13} style={{ color: 'var(--accent-orange)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-orange)' }}>Tower Masteries</span>
            <span className="text-xs ml-1" style={{ color: 'var(--accent-orange)', opacity: 0.7 }}>— needed to climb</span>
            {towerMasteries.total > towerMasteries.shown.length && (
              <span className="text-xs ml-auto" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-orange)', opacity: 0.7 }}>
                {towerMasteries.total} left to 350
              </span>
            )}
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {towerMasteries.shown.map((m) => (
              <div key={`${m.level}-${m.tier}-${m.item}`} className="px-4 py-2.5 space-y-1.5">
                <div className="flex items-center gap-2">
                  <Building2 size={12} style={{ color: 'var(--accent-orange)', flexShrink: 0 }} />
                  <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    <ItemIcon item={m.item} />{m.item}
                  </span>
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Floor {m.level}{m.level === towerLevel + 1 ? ' · next' : ''} · {m.tier === 3 ? 'Mega' : 'Grand'}
                  </span>
                  <span className="text-xs ml-auto flex-shrink-0" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-orange)' }}>
                    {m.count.toLocaleString()}{m.estimated ? '+' : ''} / {m.target.toLocaleString()}
                  </span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden ml-5" style={{ background: 'var(--surface-inset)' }}>
                  <div className="h-full rounded-full" style={{ width: `${Math.round(m.pct * 100)}%`, background: 'var(--accent-orange)' }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Passive tower mastery requirements */}
      {passiveTowerMasteries.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-yellow-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-yellow-bg)', borderBottom: '1px solid var(--accent-yellow-border)' }}>
            <Hammer size={13} style={{ color: 'var(--accent-yellow)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-yellow)' }}>Passive Tower Masteries</span>
            <span className="text-xs ml-1" style={{ color: 'var(--accent-yellow)', opacity: 0.7 }}>— passive materials only</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {passiveTowerMasteries.map((m) => (
              <div key={`${m.level}-${m.tier}-${m.item}`} className="px-4 py-2.5 space-y-1.5">
                <div className="flex items-center gap-2">
                  <Building2 size={12} style={{ color: 'var(--accent-yellow)', flexShrink: 0 }} />
                  <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    <ItemIcon item={m.item} />{m.item}
                  </span>
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    Floor {m.level} · {m.level - towerLevel} away · {m.tier === 3 ? 'Mega' : 'Grand'}
                  </span>
                  <span className="text-xs ml-auto flex-shrink-0" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-yellow)' }}>
                    {m.count.toLocaleString()}{m.estimated ? '+' : ''} / {m.target.toLocaleString()}
                  </span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden ml-5" style={{ background: 'var(--surface-inset)' }}>
                  <div className="h-full rounded-full" style={{ width: `${Math.round(m.pct * 100)}%`, background: 'var(--accent-yellow)' }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Do right now */}
      {hasDoNow && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-green-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-green-bg)', borderBottom: '1px solid var(--accent-green-border)' }}>
            <Zap size={13} style={{ color: 'var(--accent-green)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-green)' }}>Do right now</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {readyToTurnIn.map(q => (
              <div key={q.id} className="px-4 py-2.5 flex items-center gap-2">
                <CheckCircle2 size={12} style={{ color: 'var(--accent-green)', flexShrink: 0 }} />
                <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Turn in: {q.name}</span>
                <span className="text-xs ml-auto flex-shrink-0" style={{ color: 'var(--text-muted)' }}>{q.npc}</span>
              </div>
            ))}
            {craftNowItems.map(({ item, deficit, totalNeeded }) => {
              const have = inventory[item] ?? 0;
              return (
                <div key={item} className="px-4 py-2.5 flex items-center gap-2">
                  <Hammer size={12} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
                  <span className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Craft: <ItemIcon item={item} />{item}</span>
                  <span className="text-xs ml-auto flex-shrink-0" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-blue)' }}>
                    ×{deficit} needed · {have}/{totalNeeded}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Craft/Grow to complete */}
      {craftGrowList.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-blue-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-blue-bg)', borderBottom: '1px solid var(--accent-blue-border)' }}>
            <Hammer size={13} style={{ color: 'var(--accent-blue)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-blue)' }}>Craft/Grow to complete</span>
            <span className="text-xs ml-1" style={{ color: 'var(--accent-blue)', opacity: 0.7 }}>— clear path, just needs crafting or growing</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {craftGrowList.map(({ quest, craftItems, cropItems, pctReady, closeToReady }) => (
              <div key={quest.id} className="px-4 py-3">
                <div className="flex items-center gap-2 flex-wrap mb-1.5">
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{quest.name}</span>
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{quest.npc}</span>
                  {closeToReady && (
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold ml-auto"
                      style={{ background: 'var(--accent-green-bg)', color: 'var(--accent-green)', border: '1px solid var(--accent-green-border)' }}
                    >
                      almost there — {Math.round(pctReady * 100)}%
                    </span>
                  )}
                </div>
                <div className="h-1 rounded-full overflow-hidden mb-2.5" style={{ background: 'var(--border-default)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.round(pctReady * 100)}%`, background: closeToReady ? 'var(--accent-green)' : 'var(--accent-blue)' }}
                  />
                </div>
                <div className="space-y-2">
                  {craftItems.map(({ item, have, need, ingredients }) => (
                    <div key={item}>
                      <div className="flex items-center gap-2 mb-1">
                        <Hammer size={10} style={{ color: 'var(--accent-blue)', flexShrink: 0 }} />
                        <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>
                        <span className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                          {have}/{need}
                        </span>
                      </div>
                      <div className="flex flex-col gap-1 ml-4">
                        {ingredients.map(({ item: ing, have: haveIng, needed, ready, grows, totalMinutes, subIngredients }) => (
                          <div key={ing} className="flex flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <div
                                className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full"
                                style={{
                                  background: ready ? 'var(--accent-green-bg)' : 'var(--surface-inset)',
                                  border: `1px solid ${ready ? 'var(--accent-green-border)' : 'var(--border-subtle)'}`,
                                }}
                              >
                                <span style={{ color: ready ? 'var(--accent-green)' : 'var(--text-muted)' }}><ItemIcon item={ing} />{ing}</span>
                                <span className="font-semibold" style={{ fontFamily: 'var(--font-mono)', color: ready ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                                  {haveIng}/{needed}
                                </span>
                              </div>
                              {!ready && grows !== undefined && totalMinutes !== undefined && (
                                <span className="text-[10px]" style={{ color: 'var(--accent-green)' }}>
                                  {grows} grow{grows !== 1 ? 's' : ''} · {growDoneLabel(totalMinutes)}
                                </span>
                              )}
                            </div>
                            {subIngredients && subIngredients.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 ml-4">
                                {subIngredients.map(({ item: subIng, have: subHave, needed: subNeeded, ready: subReady, grows: subGrows, totalMinutes: subTotalMinutes }) => (
                                  <div key={subIng} className="flex items-center gap-1">
                                    <div
                                      className="flex items-center gap-1 px-1.5 py-0.5 rounded-full"
                                      style={{
                                        background: subReady ? 'var(--accent-green-bg)' : 'var(--surface-inset)',
                                        border: `1px solid ${subReady ? 'var(--accent-green-border)' : 'var(--border-subtle)'}`,
                                      }}
                                    >
                                      <span className="text-[10px]" style={{ color: subReady ? 'var(--accent-green)' : 'var(--text-muted)' }}>{subIng}</span>
                                      <span className="text-[10px] font-semibold" style={{ fontFamily: 'var(--font-mono)', color: subReady ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                                        {subHave}/{subNeeded}
                                      </span>
                                    </div>
                                    {!subReady && subGrows !== undefined && subTotalMinutes !== undefined && (
                                      <span className="text-[10px]" style={{ color: 'var(--accent-green)' }}>
                                        {subGrows} grow{subGrows !== 1 ? 's' : ''} · {growDoneLabel(subTotalMinutes)}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  {cropItems.map(({ item, have, need, grows, totalMinutes }) => {
                    const doneLabel = growDoneLabel(totalMinutes);
                    const ready = have >= need;
                    return (
                      <div key={item} className="flex items-center justify-between gap-2 ml-4">
                        <div className="flex items-center gap-2 min-w-0">
                          <Sprout size={10} style={{ color: 'var(--accent-green)', flexShrink: 0 }} />
                          <span className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>
                          <span className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: ready ? 'var(--accent-green)' : 'var(--text-muted)' }}>
                            {have}/{need}
                          </span>
                        </div>
                        {!ready && (
                          <span className="text-[11px] flex-shrink-0" style={{ color: 'var(--accent-green)' }}>
                            {grows} grow{grows !== 1 ? 's' : ''} · {doneLabel}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Bottleneck items */}
        <BottleneckPanel entries={bottlenecks} hint="— no easy source" />

        {/* Crops to grow */}
        {cropItems.length > 0 && (
          <div
            className="rounded-xl overflow-hidden"
            style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-green-bg)', borderBottom: '1px solid var(--accent-green-border)' }}>
              <Sprout size={13} style={{ color: 'var(--accent-green)' }} />
              <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-green)' }}>Crops to grow</span>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {cropItems.map(({ item, have, totalNeeded, grows, growMinutes, totalMinutes, priority }) => {
                const doneLabel = growDoneLabel(totalMinutes);
                return (
                  <div key={item} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Clock size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm" style={{ color: 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>
                          {priority === 'nextup' && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold" style={{ background: 'var(--accent-purple-bg)', color: 'var(--accent-purple)', border: '1px solid var(--accent-purple-border)' }}>
                              next up
                            </span>
                          )}
                        </div>
                        <div className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                          have {have} / need {totalNeeded}
                        </div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          {forQuests(questsNeeding(item, priority === 'active' ? activeQuests : nextUpQuests))}
                        </div>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                        {grows} grow{grows !== 1 ? 's' : ''} · {formatDuration(growMinutes)}/cycle
                      </div>
                      <div className="text-xs font-medium" style={{ color: 'var(--accent-green)' }}>{doneLabel}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Crops for crafting */}
        {craftingCrops.length > 0 && (
          <div
            className="rounded-xl overflow-hidden"
            style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}
          >
            <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-blue-bg)', borderBottom: '1px solid var(--accent-blue-border)' }}>
              <Hammer size={13} style={{ color: 'var(--accent-blue)' }} />
              <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-blue)' }}>Crops for crafting</span>
            </div>
            <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {craftingCrops.map(({ item, have, totalNeeded, grows, growMinutes, totalMinutes, quests, activeCount, nextupCount, breakdown }) => {
                const doneLabel = growDoneLabel(totalMinutes);
                return (
                  <div key={item} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Clock size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm" style={{ color: 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>
                          {activeCount > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold" style={{ background: 'var(--accent-yellow-bg)', color: 'var(--accent-yellow)', border: '1px solid var(--accent-yellow-border)' }}>
                              {activeCount} active
                            </span>
                          )}
                          {nextupCount > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold" style={{ background: 'var(--accent-purple-bg)', color: 'var(--accent-purple)', border: '1px solid var(--accent-purple-border)' }}>
                              {nextupCount} next up
                            </span>
                          )}
                        </div>
                        <div className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                          have {have} / need {totalNeeded}
                        </div>
                        {breakdown.length > 1 ? (
                          <ul className="mt-0.5 space-y-0.5">
                            {breakdown.map(({ quest, tier, need }) => (
                              <li key={`${tier}-${quest}`} className="text-xs flex items-center gap-1.5 min-w-0" style={{ color: 'var(--text-muted)' }}>
                                <span
                                  className="inline-block w-1.5 h-1.5 rounded-full flex-shrink-0"
                                  style={{ background: tier === 'active' ? 'var(--accent-yellow)' : 'var(--accent-purple)' }}
                                  aria-hidden="true"
                                />
                                <span className="truncate min-w-0">{quest}</span>
                                <span className="flex-shrink-0" style={{ fontFamily: 'var(--font-mono)' }}>×{need}</span>
                                <span className="flex-shrink-0 text-[10px]" style={{ color: tier === 'active' ? 'var(--accent-yellow)' : 'var(--accent-purple)' }}>
                                  {tier === 'active' ? 'active' : 'next up'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                            {forQuests(quests)}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                        {grows} grow{grows !== 1 ? 's' : ''} · {formatDuration(growMinutes)}/cycle
                      </div>
                      <div className="text-xs font-medium" style={{ color: 'var(--accent-blue)' }}>{doneLabel}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Things to craft */}
      {craftItems.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-orange-bg)', borderBottom: '1px solid var(--accent-orange-border)' }}>
            <Hammer size={13} style={{ color: 'var(--accent-orange)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-orange)' }}>Things to craft</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {craftItems.map(({ item, deficit, totalNeeded, priority, quests, readiness, ingredients }) => {
              const have = inventory[item] ?? 0;
              return (
                <div key={item} className="px-4 py-3">
                  <div className="flex items-center gap-2 flex-wrap mb-2">
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>
                    <span className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                      ×{deficit} to craft · {have}/{totalNeeded}
                    </span>
                    {priority === 'nextup' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold" style={{ background: 'var(--accent-purple-bg)', color: 'var(--accent-purple)', border: '1px solid var(--accent-purple-border)' }}>
                        next up
                      </span>
                    )}
                    {readiness === 'now' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold ml-auto" style={{ background: 'var(--accent-green-bg)', color: 'var(--accent-green)', border: '1px solid var(--accent-green-border)' }}>
                        ready!
                      </span>
                    )}
                  </div>
                  <p className="text-xs -mt-1 mb-2" style={{ color: 'var(--text-muted)' }}>
                    {forQuests(quests)}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {ingredients.map(({ item: ing, needed, have: haveIng, ready }) => (
                      <div
                        key={ing}
                        className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full"
                        style={{
                          background: ready ? 'var(--accent-green-bg)' : haveIng > 0 ? 'var(--accent-yellow-bg)' : 'var(--surface-inset)',
                          border: `1px solid ${ready ? 'var(--accent-green-border)' : haveIng > 0 ? 'var(--accent-yellow-border)' : 'var(--border-subtle)'}`,
                        }}
                      >
                        <span style={{ color: ready ? 'var(--accent-green)' : haveIng > 0 ? 'var(--accent-yellow)' : 'var(--text-muted)' }}>
                          <ItemIcon item={ing} />{ing}
                        </span>
                        <span className="font-semibold" style={{ fontFamily: 'var(--font-mono)', color: ready ? 'var(--accent-green)' : haveIng > 0 ? 'var(--accent-yellow)' : 'var(--text-muted)' }}>
                          {haveIng}/{needed}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Cook Now */}
      {cookNowItems.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-purple-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-purple-bg)', borderBottom: '1px solid var(--accent-purple-border)' }}>
            <ChefHat size={13} style={{ color: 'var(--accent-purple)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-purple)' }}>Cook Now</span>
            <span className="text-xs ml-1" style={{ color: 'var(--accent-purple)', opacity: 0.7 }}>— meals needed for quests</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {cookNowItems.map(({ item, deficit, totalNeeded, priority, readiness, ingredients }) => {
              const have = inventory[item] ?? 0;
              return (
                <div key={item} className="px-4 py-3">
                  <div className="flex items-center gap-2 flex-wrap mb-2">
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>
                    <span className="text-xs" style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                      ×{deficit} to cook · {have}/{totalNeeded}
                    </span>
                    {priority === 'nextup' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold" style={{ background: 'var(--accent-blue-bg)', color: 'var(--accent-blue)', border: '1px solid var(--accent-blue-border)' }}>
                        next up
                      </span>
                    )}
                    {readiness === 'now' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold ml-auto" style={{ background: 'var(--accent-green-bg)', color: 'var(--accent-green)', border: '1px solid var(--accent-green-border)' }}>
                        ready!
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {ingredients.map(({ item: ing, needed, have: haveIng, ready }) => (
                      <div
                        key={ing}
                        className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full"
                        style={{
                          background: ready ? 'var(--accent-green-bg)' : haveIng > 0 ? 'var(--accent-yellow-bg)' : 'var(--surface-inset)',
                          border: `1px solid ${ready ? 'var(--accent-green-border)' : haveIng > 0 ? 'var(--accent-yellow-border)' : 'var(--border-subtle)'}`,
                        }}
                      >
                        <span style={{ color: ready ? 'var(--accent-green)' : haveIng > 0 ? 'var(--accent-yellow)' : 'var(--text-muted)' }}>
                          <ItemIcon item={ing} />{ing}
                        </span>
                        <span className="font-semibold" style={{ fontFamily: 'var(--font-mono)', color: ready ? 'var(--accent-green)' : haveIng > 0 ? 'var(--accent-yellow)' : 'var(--text-muted)' }}>
                          {haveIng}/{needed}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Gold fish — Use your mealworms here */}
      {goldFishNeeds.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-blue-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-blue-bg)', borderBottom: '1px solid var(--accent-blue-border)' }}>
            <Fish size={13} style={{ color: 'var(--accent-blue)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-blue)' }}>Use your mealworms here</span>
            <span className="text-xs ml-1" style={{ color: 'var(--accent-blue)', opacity: 0.7 }}>— manual fishing only</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {goldFishNeeds.map(({ item, have, need, location }) => {
              const pct = Math.min(have / need, 1);
              const done = have >= need;
              return (
                <div key={item} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span className="text-sm font-medium" style={{ color: done ? 'var(--accent-green)' : 'var(--text-primary)' }}><ItemIcon item={item} />{item}</span>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-xs" style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>{location}</span>
                      <span className="text-xs font-semibold" style={{ fontFamily: 'var(--font-mono)', color: done ? 'var(--accent-green)' : 'var(--accent-yellow)' }}>
                        {have}/{need}
                      </span>
                    </div>
                  </div>
                  <div className="h-1 rounded-full overflow-hidden" style={{ background: 'var(--border-default)' }}>
                    <div className="h-full rounded-full" style={{ width: `${Math.round(pct * 100)}%`, background: done ? 'var(--accent-green)' : 'var(--accent-blue)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Next help requests */}
      {helpRequestHintList.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-yellow-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-yellow-bg)', borderBottom: '1px solid var(--accent-yellow-border)' }}>
            <Users size={13} style={{ color: 'var(--accent-yellow)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-yellow)' }}>Next help requests</span>
            <span className="text-xs ml-1" style={{ color: 'var(--accent-yellow)', opacity: 0.7 }}>— gift loved items to unlock new quests</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {helpRequestHintList.map(({ npc, nextHelpLv, npcLv, gap, lovedItemStats }) => (
              <div key={npc} className="px-4 py-3">
                <div className="mb-2.5">
                  <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{npc}</span>
                  <div className="flex flex-wrap gap-2 mt-1">
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold"
                      style={{
                        background: gap <= 5 ? 'var(--accent-green-bg)' : 'var(--accent-orange-bg)',
                        color: gap <= 5 ? 'var(--accent-green)' : 'var(--accent-orange)',
                        border: `1px solid ${gap <= 5 ? 'var(--accent-green-border)' : 'var(--accent-orange-border)'}`,
                      }}
                    >
                      lv {npcLv}/{nextHelpLv} · {gap} to go
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {lovedItemStats.map(({ item, have, atMax, nearMax }) => (
                    <div
                      key={item}
                      className="flex items-center gap-1.5 text-xs px-2 py-1 rounded-lg"
                      style={{
                        background: atMax ? 'var(--accent-green-bg)' : nearMax ? 'var(--accent-yellow-bg)' : 'var(--surface-inset)',
                        border: `1px solid ${atMax ? 'var(--accent-green-border)' : nearMax ? 'var(--accent-yellow-border)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      {(atMax || nearMax) && <Gift size={10} style={{ color: atMax ? 'var(--accent-green)' : 'var(--accent-yellow)', flexShrink: 0 }} />}
                      <span className="font-medium" style={{ color: atMax ? 'var(--accent-green)' : nearMax ? 'var(--accent-yellow)' : 'var(--text-secondary)' }}><ItemIcon item={item} />{item}</span>
                      <span className="font-semibold" style={{ fontFamily: 'var(--font-mono)', color: atMax ? 'var(--accent-green)' : nearMax ? 'var(--accent-yellow)' : 'var(--text-muted)' }}>{have}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Cooking unlock hints */}
      {cookingHintList.length > 0 && (
        <div
          className="rounded-xl overflow-hidden"
          style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-purple-border)' }}
        >
          <div className="px-4 py-2.5 flex items-center gap-2" style={{ background: 'var(--accent-purple-bg)', borderBottom: '1px solid var(--accent-purple-border)' }}>
            <ChefHat size={13} style={{ color: 'var(--accent-purple)' }} />
            <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'var(--accent-purple)' }}>Cooking unlocks</span>
            <span className="text-xs ml-1" style={{ color: 'var(--accent-purple)', opacity: 0.7 }}>— give loved items to level up NPCs</span>
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {cookingHintList.map(({ recipe, npc, npcLvRequired, cookingLvRequired, npcLv, cookingLv, npcMet, cookingMet, lovedItemStats }) => (
              <div key={recipe} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3 mb-2.5">
                  <div>
                    <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{recipe}</span>
                    <div className="flex flex-wrap gap-2 mt-1">
                      <span
                        className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold"
                        style={{
                          background: npcMet ? 'var(--accent-green-bg)' : 'var(--accent-orange-bg)',
                          color: npcMet ? 'var(--accent-green)' : 'var(--accent-orange)',
                          border: `1px solid ${npcMet ? 'var(--accent-green-border)' : 'var(--accent-orange-border)'}`,
                        }}
                      >
                        {npc} lv {npcLv}/{npcLvRequired}
                      </span>
                      {cookingLvRequired > 0 && (
                        <span
                          className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold"
                          style={{
                            background: cookingMet ? 'var(--accent-green-bg)' : 'var(--accent-blue-bg)',
                            color: cookingMet ? 'var(--accent-green)' : 'var(--accent-blue)',
                            border: `1px solid ${cookingMet ? 'var(--accent-green-border)' : 'var(--accent-blue-border)'}`,
                          }}
                        >
                          Cooking lv {cookingLv}/{cookingLvRequired}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {lovedItemStats.map(({ item, have, atMax, nearMax }) => (
                    <div
                      key={item}
                      className="flex items-center gap-1.5 text-xs px-2 py-1 rounded-lg"
                      style={{
                        background: atMax ? 'var(--accent-green-bg)' : nearMax ? 'var(--accent-yellow-bg)' : 'var(--surface-inset)',
                        border: `1px solid ${atMax ? 'var(--accent-green-border)' : nearMax ? 'var(--accent-yellow-border)' : 'var(--border-subtle)'}`,
                      }}
                    >
                      {(atMax || nearMax) && <Gift size={10} style={{ color: atMax ? 'var(--accent-green)' : 'var(--accent-yellow)', flexShrink: 0 }} />}
                      <span className="font-medium" style={{ color: atMax ? 'var(--accent-green)' : nearMax ? 'var(--accent-yellow)' : 'var(--text-secondary)' }}><ItemIcon item={item} />{item}</span>
                      <span className="font-semibold" style={{ fontFamily: 'var(--font-mono)', color: atMax ? 'var(--accent-green)' : nearMax ? 'var(--accent-yellow)' : 'var(--text-muted)' }}>{have}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeQuests.length === 0 && (
        <div className="rounded-xl p-8 text-center" style={{ background: 'var(--surface-card)', border: '1px solid var(--border-subtle)' }}>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No active quests — mark quests as active to see your dashboard.</p>
        </div>
      )}
    </div>
  );
}

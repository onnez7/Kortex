import React, { useState } from 'react';
import {
  Award,
  Check,
  Compass,
  Flame,
  Gift,
  Lock,
  Shield,
  ShoppingBag,
  Sparkles,
  Swords,
} from 'lucide-react';
import {
  ONIGIRI_ACHIEVEMENTS,
  TAIYAKI_STORE_CATALOG,
  type CompanionSpeciesId,
  type HexTerrainKind,
  type StudyDashboardStats,
  type UserSettings,
} from '@kortex/shared';
import { resolveMediaUrl } from '../lib/apiClient.js';

interface GamesHubViewProps {
  settings: UserSettings;
  stats: StudyDashboardStats;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
}

const SPECIES_INFO: Record<
  CompanionSpeciesId,
  { emoji: string; name: string; role: string; unlockReq: string; minLevel?: number; storeItem?: string }
> = {
  'onigimon-kitsune': {
    emoji: '🦊',
    name: 'Kitsune Guardiã',
    role: 'Sabedoria FSRS (+Foco)',
    unlockReq: 'Inicial',
  },
  'onigimon-shiba': {
    emoji: '🐕',
    name: 'Shiba Explorador',
    role: 'Velocidade de Ritmo',
    unlockReq: 'Inicial',
  },
  'onigimon-tanuki': {
    emoji: '🦝',
    name: 'Tanuki Mestre',
    role: 'Bônus de Consistência',
    unlockReq: 'Nook Nv. 2 ou Loja',
    minLevel: 2,
    storeItem: 'comp-tanuki',
  },
  'onigimon-neko': {
    emoji: '🐱',
    name: 'Maneki Neko',
    role: 'Fortuna Taiyaki',
    unlockReq: 'Nook Nv. 4',
    minLevel: 4,
  },
  'onigimon-panda': {
    emoji: '🐼',
    name: 'Panda Bambu Sábio',
    role: 'Mestre Zen',
    unlockReq: 'Loja Taiyaki (75 🪙)',
    storeItem: 'comp-panda',
  },
  'onigimon-ryu': {
    emoji: '🐉',
    name: 'Ryu Celeste',
    role: 'Guardião dos Maduros',
    unlockReq: 'Nook Nv. 7 ou Loja',
    minLevel: 7,
    storeItem: 'comp-ryu',
  },
};

const SCENARIOS: Array<{ id: 'nature' | 'city' | 'clouds'; label: string; bg: string }> = [
  { id: 'nature', label: 'Floresta Santuário', bg: '/assets/wallpapers/forest-sanctuary.svg' },
  { id: 'city', label: 'Crepúsculo Tóquio', bg: '/assets/wallpapers/tokyo-twilight.svg' },
  { id: 'clouds', label: 'Reino das Nuvens', bg: '/assets/wallpapers/dreamy-clouds.svg' },
];

const RESTAURANT_STAGES = [
  { level: 1, title: 'Barraca Artesanal', src: '/assets/onigiri/nook/onigiri_stand.webp' },
  { level: 3, title: 'Izakaya Tradicional', src: '/assets/onigiri/nook/restaurant_i.webp' },
  { level: 5, title: 'Matcha Delights', src: '/assets/onigiri/nook/matcha_delights.webp' },
  { level: 8, title: 'Palácio Jardim', src: '/assets/onigiri/nook/garden_palace_restaurant.webp' },
  { level: 12, title: 'Santuário Lendário', src: '/assets/onigiri/nook/legendary_restaurant.webp' },
];

const HEX_TERRAINS: Array<{
  id: HexTerrainKind;
  label: string;
  emoji: string;
  color: string;
  cost: number;
}> = [
  { id: 'grass', label: 'Prado Verde', emoji: '🌿', color: '#4ade80', cost: 5 },
  { id: 'sakura', label: 'Bosque Sakura', emoji: '🌸', color: '#f472b6', cost: 10 },
  { id: 'water', label: 'Lago Cristalino', emoji: '💧', color: '#38bdf8', cost: 5 },
  { id: 'sand', label: 'Praia Dourada', emoji: '🏖️', color: '#fde047', cost: 5 },
  { id: 'mountain', label: 'Monte Fuji', emoji: '🗻', color: '#94a3b8', cost: 12 },
  { id: 'torii', label: 'Portal Torii', emoji: '⛩️', color: '#ef4444', cost: 20 },
  { id: 'teahouse', label: 'Casa de Chá', emoji: '🍵', color: '#84cc16', cost: 18 },
  { id: 'lighthouse', label: 'Castelo / Farol', emoji: '🏯', color: '#fb923c', cost: 22 },
  { id: 'onsen', label: 'Fonte Onsen', emoji: '♨️', color: '#c084fc', cost: 25 },
];

function currentWeekKey(): string {
  const now = new Date();
  const jan1 = new Date(now.getFullYear(), 0, 1);
  const days = Math.floor((now.getTime() - jan1.getTime()) / 86_400_000);
  const wk = Math.ceil((days + jan1.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${String(wk).padStart(2, '0')}`;
}

export const GamesHubView: React.FC<GamesHubViewProps> = ({
  settings,
  stats,
  onUpdateSettings,
}) => {
  const [tab, setTab] = useState<'missions' | 'nook' | 'onigimon' | 'hexland' | 'achievements'>(
    'missions'
  );
  const [selectedBrush, setSelectedBrush] = useState<HexTerrainKind>('sakura');

  const gam = settings.gamification;
  const owned = new Set(gam.ownedItems || ['skin-stand']);
  const todayStr = new Date().toISOString().slice(0, 10);
  const weekKey = currentWeekKey();

  const claimedOrders =
    gam.sushiOrdersDate === todayStr ? new Set(gam.sushiOrdersClaimed || []) : new Set<string>();
  const claimedMissions =
    gam.dailyMissionsDate === todayStr
      ? new Set(gam.dailyMissionsClaimed || [])
      : new Set<string>();
  const weeklyChestDone = gam.weeklyChestWeekKey === weekKey && Boolean(gam.weeklyChestClaimed);

  const todayPomoCycles =
    (settings.studyTools?.pomodoroHistory || []).find((d) => d.date === todayStr)
      ?.completedCycles || 0;

  // Daily Missions
  const dailyMissions = [
    {
      id: 'dm_30_cards',
      title: 'Revisar 30 cartões hoje',
      progress: `${Math.min(30, stats.studiedToday)}/30 cartões`,
      pct: Math.min(100, Math.round((stats.studiedToday / 30) * 100)),
      done: stats.studiedToday >= 30,
      coins: 20,
      xp: 50,
    },
    {
      id: 'dm_90_ret',
      title: 'Manter 90%+ de retenção (mín. 15 cartões)',
      progress: `${stats.studiedToday >= 15 ? stats.trueRetentionPct : 0}% retenção (${Math.min(15, stats.studiedToday)}/15)`,
      pct:
        stats.studiedToday >= 15 && stats.trueRetentionPct >= 90
          ? 100
          : Math.min(90, Math.round((stats.studiedToday / 15) * 80)),
      done: stats.studiedToday >= 15 && stats.trueRetentionPct >= 90,
      coins: 25,
      xp: 65,
    },
    {
      id: 'dm_1_pomo',
      title: 'Completar 1 ciclo Pomodoro de foco',
      progress: `${Math.min(1, todayPomoCycles)}/1 ciclo`,
      pct: todayPomoCycles >= 1 ? 100 : 0,
      done: todayPomoCycles >= 1,
      coins: 20,
      xp: 45,
    },
  ];

  const claimDailyMission = async (id: string, coins: number, xp: number) => {
    if (claimedMissions.has(id)) return;
    const nextClaimed = [...Array.from(claimedMissions), id];
    const nextXp = gam.nookXp + xp;
    const nextLevel = Math.max(gam.nookLevel, Math.floor(1 + Math.sqrt(nextXp / 120)));
    await onUpdateSettings({
      ...settings,
      gamification: {
        ...gam,
        coins: gam.coins + coins,
        nookXp: nextXp,
        nookLevel: nextLevel,
        dailyMissionsDate: todayStr,
        dailyMissionsClaimed: nextClaimed,
      },
    });
  };

  const weeklyGoal = Math.max(50, gam.weeklyTarget || 350);
  const weeklyPct = Math.min(100, Math.round((stats.studiedThisWeek / weeklyGoal) * 100));

  const claimWeeklyChest = async () => {
    if (weeklyChestDone || stats.studiedThisWeek < weeklyGoal) return;
    const nextXp = gam.nookXp + 200;
    const nextLevel = Math.max(gam.nookLevel, Math.floor(1 + Math.sqrt(nextXp / 120)));
    await onUpdateSettings({
      ...settings,
      gamification: {
        ...gam,
        coins: gam.coins + 80,
        nookXp: nextXp,
        nookLevel: nextLevel,
        hexKeysUnlocked: (gam.hexKeysUnlocked || 0) + 1,
        weeklyChestWeekKey: weekKey,
        weeklyChestClaimed: true,
      },
    });
  };

  const buyStreakFreeze = async () => {
    const freezes = gam.streakFreezesOwned ?? 0;
    if (freezes >= 5) return;
    if (gam.coins < 45) {
      window.alert(`Você precisa de 45 🪙 para comprar um Congelamento de Ofensiva (saldo: ${gam.coins} 🪙).`);
      return;
    }
    await onUpdateSettings({
      ...settings,
      gamification: {
        ...gam,
        coins: gam.coins - 45,
        streakFreezesOwned: freezes + 1,
      },
    });
  };

  // Sushi Rush Daily Order Tickets
  const sushiTickets = [
    {
      id: 'rush_15',
      title: 'Pedido Expresso #1 · 15 Revisões',
      done: stats.studiedToday >= 15,
      rewardCoins: 15,
      rewardXp: 40,
      progress: `${Math.min(15, stats.studiedToday)}/15`,
    },
    {
      id: 'rush_goal',
      title: `Pedido Especial #2 · Bater Meta Diária (${gam.dailyTarget})`,
      done: stats.studiedToday >= gam.dailyTarget,
      rewardCoins: 30,
      rewardXp: 90,
      progress: `${Math.min(gam.dailyTarget, stats.studiedToday)}/${gam.dailyTarget}`,
    },
    {
      id: 'rush_ret',
      title: 'Pedido Chef #3 · 25+ Cards com Retenção ≥ 85%',
      done: stats.studiedToday >= 25 && stats.trueRetentionPct >= 85,
      rewardCoins: 35,
      rewardXp: 100,
      progress: `${stats.trueRetentionPct}% ret.`,
    },
  ];

  const claimTicket = async (ticketId: string, coins: number, xp: number) => {
    if (claimedOrders.has(ticketId)) return;
    const nextClaimed = [...Array.from(claimedOrders), ticketId];
    const nextXp = gam.nookXp + xp;
    const nextLevel = Math.max(gam.nookLevel, Math.floor(1 + Math.sqrt(nextXp / 120)));
    await onUpdateSettings({
      ...settings,
      gamification: {
        ...gam,
        coins: gam.coins + coins,
        nookXp: nextXp,
        nookLevel: nextLevel,
        sushiOrdersDate: todayStr,
        sushiOrdersClaimed: nextClaimed,
      },
    });
  };

  const buyOrEquipItem = async (
    itemId: string,
    price: number,
    category: string,
    assetUrl?: string
  ) => {
    if (owned.has(itemId)) {
      if (category === 'restaurant' && assetUrl) {
        await onUpdateSettings({
          ...settings,
          gamification: { ...gam, equippedRestaurant: assetUrl },
        });
      }
      return;
    }
    if (gam.coins < price) {
      window.alert(`Moedas insuficientes! Saldo: ${gam.coins} 🪙 · Preço: ${price} 🪙.`);
      return;
    }
    const nextOwned = [...Array.from(owned), itemId];
    await onUpdateSettings({
      ...settings,
      gamification: {
        ...gam,
        coins: gam.coins - price,
        ownedItems: nextOwned,
        hexKeysUnlocked:
          itemId === 'decor-hex-key' ? (gam.hexKeysUnlocked || 0) + 1 : gam.hexKeysUnlocked,
        ...(category === 'restaurant' && assetUrl ? { equippedRestaurant: assetUrl } : {}),
      },
    });
  };

  // Hexagon Land radius (2 by default = 19 hexes; 3 when expanded = 37 hexes!)
  const hexRadius = owned.has('decor-hex-key') || (gam.hexKeysUnlocked || 0) > 0 ? 3 : 2;
  const hexCoords: Array<{ q: number; r: number }> = [];
  for (let q = -hexRadius; q <= hexRadius; q++) {
    for (
      let r = Math.max(-hexRadius, -q - hexRadius);
      r <= Math.min(hexRadius, -q + hexRadius);
      r++
    ) {
      hexCoords.push({ q, r });
    }
  }
  const placedMap = new Map((gam.hexTiles || []).map((t) => [`${t.q},${t.r}`, t.terrain]));

  const handleHexClick = async (q: number, r: number) => {
    const brushInfo = HEX_TERRAINS.find((b) => b.id === selectedBrush)!;
    if (selectedBrush === 'onsen' && !owned.has('decor-onsen')) {
      window.alert('Desbloqueie a Fonte Termal Onsen na Loja do Mr. Taiyaki primeiro!');
      return;
    }
    const existing = placedMap.get(`${q},${r}`);
    const cost = existing ? 2 : brushInfo.cost;
    if (gam.coins < cost) {
      window.alert(`Você precisa de ${cost} 🪙 para construir neste território!`);
      return;
    }
    const filtered = (gam.hexTiles || []).filter((t) => !(t.q === q && t.r === r));
    await onUpdateSettings({
      ...settings,
      gamification: {
        ...gam,
        coins: gam.coins - cost,
        hexTiles: [...filtered, { q, r, terrain: selectedBrush }],
      },
    });
  };

  const team = gam.onigimonTeam || ['onigimon-kitsune', 'onigimon-shiba'];
  const toggleTeamMember = async (spId: CompanionSpeciesId) => {
    const inTeam = team.includes(spId);
    const nextTeam = inTeam
      ? team.length > 1
        ? team.filter((x) => x !== spId)
        : team
      : team.length < 6
        ? [...team, spId]
        : team;
    await onUpdateSettings({
      ...settings,
      gamification: {
        ...gam,
        onigimonTeam: nextTeam,
        companion: {
          ...gam.companion,
          speciesId: spId,
          nickname: SPECIES_INFO[spId].name.split(' ')[0],
        },
      },
    });
  };

  return (
    <div className="max-w-5xl mx-auto py-4 px-4 space-y-4 pb-24 md:pb-10 text-xs">
      {/* Header */}
      <div className="onigiri-card px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-5 h-5" style={{ color: 'var(--accent-color)' }} />
          <div>
            <h1 className="text-base font-bold">Kortex Gamification Hub</h1>
            <p className="text-[11px] opacity-65">
              Nível {gam.nookLevel} ({gam.nookXp} XP) · <b>🪙 {gam.coins} Taiyaki</b> ·{' '}
              <b>🧊 {gam.streakFreezesOwned ?? 0} Congelamentos</b>
            </p>
          </div>
        </div>

        <div
          className="flex flex-wrap gap-1 p-1 rounded-xl font-semibold"
          style={{ background: 'var(--surface-input)' }}
        >
          {[
            { id: 'missions', label: '🎯 Missões & Ofensiva' },
            { id: 'nook', label: '🍱 Nook & Loja' },
            { id: 'onigimon', label: '🦊 Onigimon (6x)' },
            { id: 'hexland', label: '🏝️ Hexagon Land' },
            { id: 'achievements', label: '🏅 Medalhas & Dango' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className="px-3 py-1.5 rounded-lg cursor-pointer"
              style={{
                background: tab === t.id ? 'var(--accent-color)' : 'transparent',
                color: tab === t.id ? 'var(--accent-fg)' : 'var(--fg)',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: DAILY MISSIONS, WEEKLY CHEST & STREAK FREEZE */}
      {tab === 'missions' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Daily Missions */}
            <div className="lg:col-span-2 onigiri-card p-5 space-y-3.5">
              <div className="oni-eyebrow flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>MISSÕES DIÁRIAS DE HOJE</span>
              </div>

              <div className="space-y-2.5">
                {dailyMissions.map((m) => {
                  const claimed = claimedMissions.has(m.id);
                  return (
                    <div
                      key={m.id}
                      className="p-3.5 rounded-2xl border space-y-2"
                      style={{
                        background: 'var(--surface-subtle)',
                        borderColor: m.done ? 'var(--accent-color)' : 'var(--border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm">{m.title}</div>
                          <div className="text-[11px] opacity-70">
                            {m.progress} · Recompensa: <b>+{m.coins} 🪙</b> e <b>+{m.xp} XP</b>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!m.done || claimed}
                          onClick={() => void claimDailyMission(m.id, m.coins, m.xp)}
                          className="onigiri-btn-primary px-3.5 py-1.5 rounded-xl disabled:opacity-40 shrink-0 cursor-pointer"
                        >
                          {claimed ? '✓ Resgatado' : m.done ? 'Resgatar!' : 'Em progresso'}
                        </button>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden bg-black/20">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${m.pct}%`, background: 'var(--accent-color)' }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Weekly Chest + Streak Freeze */}
            <div className="space-y-4">
              <div className="onigiri-card p-5 space-y-3">
                <div className="oni-eyebrow flex items-center gap-1.5">
                  <Gift className="w-3.5 h-3.5 text-amber-400" />
                  <span>BAÚ SEMANAL ({weekKey})</span>
                </div>
                <p className="opacity-75">
                  Estude <b>{weeklyGoal} cartões</b> na semana para abrir o Baú Dourado (+80 🪙, +200 XP e +1 Chave Hexagon)!
                </p>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span>{stats.studiedThisWeek}/{weeklyGoal} cartões</span>
                    <span className="font-bold">{weeklyPct}%</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden bg-black/20">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${weeklyPct}%`, background: '#fbbf24' }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={weeklyChestDone || stats.studiedThisWeek < weeklyGoal}
                  onClick={() => void claimWeeklyChest()}
                  className="onigiri-btn-primary w-full py-2 rounded-xl disabled:opacity-40 cursor-pointer"
                >
                  {weeklyChestDone
                    ? '✓ Baú Semanal Aberto!'
                    : stats.studiedThisWeek >= weeklyGoal
                      ? '🎁 Abrir Baú Semanal!'
                      : 'Continue estudando...'}
                </button>
              </div>

              <div className="onigiri-card p-5 space-y-3">
                <div className="oni-eyebrow flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-sky-400" />
                  <span>CONGELAMENTO DE OFENSIVA</span>
                </div>
                <p className="opacity-75">
                  Protege automaticamente sua ofensiva pessoal e de amigos caso você perca 1 dia. Estoque atual:{' '}
                  <b className="text-sky-300">{gam.streakFreezesOwned ?? 0}/5 🧊</b>
                </p>
                <button
                  type="button"
                  disabled={(gam.streakFreezesOwned ?? 0) >= 5}
                  onClick={() => void buyStreakFreeze()}
                  className="w-full py-2 rounded-xl border font-semibold hover:bg-[var(--highlight-bg)] disabled:opacity-45 cursor-pointer"
                  style={{ borderColor: 'var(--border)' }}
                >
                  {(gam.streakFreezesOwned ?? 0) >= 5
                    ? 'Estoque Máximo (5/5)'
                    : 'Comprar Streak Freeze · 45 🪙'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: NOOK LEVEL EVOLUTION, SUSHI RUSH & STORE */}
      {tab === 'nook' && (
        <div className="space-y-4">
          {/* Restaurant Evolution Showcase */}
          <div className="onigiri-card p-5 space-y-3">
            <div className="oni-eyebrow">EVOLUÇÃO DO RESTAURANTE NOOK (NV. ATUAL: {gam.nookLevel})</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {RESTAURANT_STAGES.map((st) => {
                const unlocked = gam.nookLevel >= st.level;
                return (
                  <div
                    key={st.level}
                    className={`p-3 rounded-2xl border text-center space-y-1.5 ${
                      unlocked ? '' : 'opacity-45 grayscale'
                    }`}
                    style={{
                      background: 'var(--surface-subtle)',
                      borderColor: unlocked ? 'var(--accent-color)' : 'var(--border)',
                    }}
                  >
                    <img
                      src={resolveMediaUrl(st.src)}
                      alt={st.title}
                      className="w-14 h-14 mx-auto object-contain"
                    />
                    <div className="font-bold text-[11px] leading-tight">{st.title}</div>
                    <div className="text-[10px] opacity-65">Nível {st.level}+</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sushi Rush Daily Tickets */}
          <div className="onigiri-card p-5 space-y-3">
            <div className="oni-eyebrow">SUSHI RUSH · PEDIDOS DIÁRIOS</div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {sushiTickets.map((tk) => {
                const isClaimed = claimedOrders.has(tk.id);
                return (
                  <div
                    key={tk.id}
                    className="p-4 rounded-2xl border flex flex-col justify-between gap-3"
                    style={{
                      background: 'var(--surface-subtle)',
                      borderColor: tk.done ? 'var(--accent-color)' : 'var(--border)',
                    }}
                  >
                    <div>
                      <div className="font-bold text-sm">{tk.title}</div>
                      <div className="opacity-70 mt-1">
                        Progresso: <b>{tk.progress}</b> · Recompensa: <b>+{tk.rewardCoins} 🪙</b>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!tk.done || isClaimed}
                      onClick={() => void claimTicket(tk.id, tk.rewardCoins, tk.rewardXp)}
                      className="onigiri-btn-primary py-2 rounded-xl disabled:opacity-40 cursor-pointer"
                    >
                      {isClaimed ? '✓ Entregue Hoje' : tk.done ? 'Resgatar Moedas!' : 'Em preparo...'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mr. Taiyaki Store */}
          <div className="onigiri-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="oni-eyebrow flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>LOJA EXPANDIDA DO MR. TAIYAKI</span>
              </span>
              <span className="font-bold text-amber-400">🪙 {gam.coins} disponíveis</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {TAIYAKI_STORE_CATALOG.map((item) => {
                const isOwned = owned.has(item.id);
                const isEquipped = item.assetUrl && gam.equippedRestaurant === item.assetUrl;
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-2xl border flex flex-col justify-between gap-3"
                    style={{ background: 'var(--surface-subtle)', borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-start gap-3">
                      {item.assetUrl ? (
                        <img
                          src={item.assetUrl}
                          alt={item.name}
                          className="w-14 h-14 object-contain shrink-0"
                        />
                      ) : (
                        <div className="text-3xl">{item.icon}</div>
                      )}
                      <div>
                        <div className="font-bold">{item.name}</div>
                        <p className="text-[11px] opacity-75 mt-0.5">{item.description}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        void buyOrEquipItem(item.id, item.price, item.category, item.assetUrl)
                      }
                      className="onigiri-btn-primary py-2 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {isEquipped ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Equipado</span>
                        </>
                      ) : isOwned ? (
                        <span>{item.category === 'restaurant' ? 'Equipar Visual' : '✓ Adquirido'}</span>
                      ) : (
                        <span>Comprar · {item.price} 🪙</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ONIGIMON TEAM (UP TO 6) & SCENARIOS */}
      {tab === 'onigimon' && (
        <div className="onigiri-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="oni-eyebrow">EQUIPE ONIGIMON ({team.length}/6) & CENÁRIOS</div>
              <p className="opacity-75 mt-0.5">
                No modo Batalha RPG do Revisor, acertos Bom e Fácil causam dano direto aos Bosses!
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Swords className="w-4 h-4 text-amber-400" />
              <select
                value={gam.reviewerHudMode || 'minimal'}
                onChange={(e) =>
                  void onUpdateSettings({
                    ...settings,
                    gamification: {
                      ...gam,
                      reviewerHudMode: e.target.value as 'off' | 'minimal' | 'battle',
                    },
                  })
                }
                className="oni-input px-3 py-1.5"
              >
                <option value="minimal">HUD Reviewer: Minimalista</option>
                <option value="battle">HUD Reviewer: Batalha RPG</option>
                <option value="off">HUD Reviewer: Desativado</option>
              </select>
            </div>
          </div>

          {/* Scenario Stage Preview */}
          <div
            className="h-32 rounded-2xl bg-cover bg-center border p-4 flex items-end justify-between"
            style={{
              backgroundImage: `url("${
                SCENARIOS.find((s) => s.id === (gam.onigimonScenario || 'nature'))?.bg ||
                SCENARIOS[0].bg
              }")`,
              borderColor: 'var(--border)',
            }}
          >
            <div className="flex items-center gap-2 bg-black/50 backdrop-blur-xs px-3 py-1.5 rounded-full text-xl">
              {team.map((id) => (
                <span key={id} title={SPECIES_INFO[id]?.name}>
                  {SPECIES_INFO[id]?.emoji}
                </span>
              ))}
            </div>
            <div className="flex gap-1.5">
              {SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() =>
                    void onUpdateSettings({
                      ...settings,
                      gamification: { ...gam, onigimonScenario: sc.id },
                    })
                  }
                  className="px-2.5 py-1 rounded-full text-[10.5px] font-semibold bg-black/65 text-white cursor-pointer"
                  style={{
                    border:
                      (gam.onigimonScenario || 'nature') === sc.id
                        ? '1.5px solid var(--accent-color)'
                        : '1px solid transparent',
                  }}
                >
                  {sc.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {(Object.keys(SPECIES_INFO) as CompanionSpeciesId[]).map((spId) => {
              const sp = SPECIES_INFO[spId];
              const unlockedByLevel = sp.minLevel ? gam.nookLevel >= sp.minLevel : true;
              const unlockedByStore = sp.storeItem ? owned.has(sp.storeItem) : false;
              const unlocked = sp.storeItem && !sp.minLevel
                ? unlockedByStore
                : unlockedByLevel || unlockedByStore;
              const isLeader = gam.companion.speciesId === spId;
              const inTeam = team.includes(spId);

              return (
                <button
                  key={spId}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => void toggleTeamMember(spId)}
                  className="p-4 rounded-2xl border-2 text-left space-y-1.5 transition-transform hover:scale-[1.01] disabled:opacity-45 cursor-pointer"
                  style={{
                    background: 'var(--surface-subtle)',
                    borderColor: isLeader
                      ? 'var(--accent-color)'
                      : inTeam
                        ? '#34d399'
                        : 'var(--border)',
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-3xl">{sp.emoji}</span>
                    {!unlocked ? (
                      <span className="text-[10px] opacity-75">🔒 {sp.unlockReq}</span>
                    ) : isLeader ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/20 text-sky-300">
                        Líder + Equipe
                      </span>
                    ) : inTeam ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300">
                        Na Equipe
                      </span>
                    ) : (
                      <span className="text-[10px] opacity-60">Clique p/ Equipe</span>
                    )}
                  </div>
                  <div className="font-bold text-sm">{sp.name}</div>
                  <div className="text-[11px] opacity-70">{sp.role}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: HEXAGON LAND */}
      {tab === 'hexland' && (
        <div className="onigiri-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="oni-eyebrow flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" />
                <span>
                  HEXAGON LAND · {hexCoords.length} TERRITÓRIOS (RAIO {hexRadius})
                </span>
              </div>
              <p className="opacity-75 mt-0.5">
                Construa biomas e monumentos japoneses com suas moedas Taiyaki!
              </p>
            </div>
            <span className="font-bold text-amber-400">🪙 {gam.coins} moedas</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {HEX_TERRAINS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBrush(b.id)}
                className="px-3 py-1.5 rounded-xl border inline-flex items-center gap-1.5 cursor-pointer"
                style={{
                  borderColor: selectedBrush === b.id ? 'var(--accent-color)' : 'var(--border)',
                  background:
                    selectedBrush === b.id ? 'var(--highlight-bg)' : 'var(--surface-subtle)',
                }}
              >
                <span>{b.emoji}</span>
                <span className="font-semibold">{b.label}</span>
                <span className="opacity-65">({b.cost}🪙)</span>
              </button>
            ))}
          </div>

          <div className="flex justify-center py-4 overflow-x-auto">
            <svg viewBox="-260 -230 520 460" className="w-full max-w-[520px] h-auto select-none">
              {hexCoords.map(({ q, r }) => {
                const size = hexRadius === 3 ? 31 : 36;
                const cx = size * Math.sqrt(3) * (q + r / 2);
                const cy = size * (3 / 2) * r;
                const terrain = placedMap.get(`${q},${r}`);
                const meta = HEX_TERRAINS.find((t) => t.id === terrain);

                const pts = Array.from({ length: 6 }, (_, i) => {
                  const angle = ((60 * i - 30) * Math.PI) / 180;
                  return `${cx + (size - 2) * Math.cos(angle)},${cy + (size - 2) * Math.sin(angle)}`;
                }).join(' ');

                return (
                  <g
                    key={`${q},${r}`}
                    onClick={() => void handleHexClick(q, r)}
                    className="cursor-pointer hover:opacity-85 transition-opacity"
                  >
                    <polygon
                      points={pts}
                      fill={meta ? meta.color : 'rgba(148, 163, 184, 0.16)'}
                      fillOpacity={meta ? 0.35 : 1}
                      stroke={meta ? meta.color : 'rgba(148, 163, 184, 0.4)'}
                      strokeWidth="2"
                    />
                    <text x={cx} y={cy + 6} textAnchor="middle" fontSize={hexRadius === 3 ? '16' : '20'}>
                      {meta ? meta.emoji : '+'}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {/* TAB 5: ACHIEVEMENTS, COMBO & FOCUS DANGO */}
      {tab === 'achievements' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="onigiri-card p-5 space-y-3">
            <div className="oni-eyebrow flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5" />
              <span>
                CONQUISTAS ({gam.achievementsEarned.length}/{ONIGIRI_ACHIEVEMENTS.length})
              </span>
            </div>
            <div className="space-y-2">
              {ONIGIRI_ACHIEVEMENTS.map((ach) => {
                const unlocked = gam.achievementsEarned.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`p-3 rounded-xl flex items-center gap-3 ${
                      unlocked ? '' : 'opacity-45 grayscale'
                    }`}
                    style={{ background: 'var(--surface-subtle)' }}
                  >
                    <span className="text-2xl">{ach.icon}</span>
                    <div>
                      <div className="font-bold">{ach.title}</div>
                      <div className="text-[11px] opacity-75">{ach.description}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="onigiri-card p-5 space-y-4">
            <div className="oni-eyebrow flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span>FOCUS DANGO & COMBO DE FOCO</span>
            </div>

            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={gam.focusComboEnabled !== false}
                onChange={(e) =>
                  void onUpdateSettings({
                    ...settings,
                    gamification: { ...gam, focusComboEnabled: e.target.checked },
                  })
                }
              />
              <span>Ativar Multiplicador de Combo de XP no Revisor (⚡ até 1.5x)</span>
            </label>

            <hr className="border-0 h-px" style={{ background: 'var(--surface-divider)' }} />

            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(gam.focusDangoEnabled)}
                onChange={(e) =>
                  void onUpdateSettings({
                    ...settings,
                    gamification: { ...gam, focusDangoEnabled: e.target.checked },
                  })
                }
              />
              <span>Ativar Bloqueio Anti-Distração Focus Dango 🍡</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">Mín. Cartões</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={gam.focusDangoMinCards ?? 20}
                  onChange={(e) =>
                    void onUpdateSettings({
                      ...settings,
                      gamification: { ...gam, focusDangoMinCards: Number(e.target.value) },
                    })
                  }
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Mín. Minutos</label>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={gam.focusDangoMinMinutes ?? 0}
                  onChange={(e) =>
                    void onUpdateSettings({
                      ...settings,
                      gamification: { ...gam, focusDangoMinMinutes: Number(e.target.value) },
                    })
                  }
                  className="oni-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">PIN Emergência</label>
                <input
                  type="text"
                  value={gam.focusDangoPin || '1234'}
                  onChange={(e) =>
                    void onUpdateSettings({
                      ...settings,
                      gamification: { ...gam, focusDangoPin: e.target.value },
                    })
                  }
                  className="oni-input w-full px-3 py-2 font-mono"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

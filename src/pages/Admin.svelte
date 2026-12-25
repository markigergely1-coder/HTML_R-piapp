<script lang="ts">
  import { onMount } from 'svelte';
  import Header from '../components/Header.svelte';
  import { MAIN_NAME_LIST } from '../lib/config';
  import {
    pastTuesdaysForDisplay,
    formatDateHuLong,
    formatMonthShortHu,
    dayOf,
    todayInHungary,
  } from '../lib/dates';
  import {
    registerAttendees,
    getAllAttendanceRecords,
    getAllMembers,
    getAttendeesByDates,
    type RawAttendance,
    type NewAttendanceRow,
  } from '../lib/firestore';
  import { regularPlayers } from '../lib/regulars';
  import { authState } from '../lib/auth.svelte';
  import { canRegister } from '../lib/registration';
  import EmptyState from '../components/EmptyState.svelte';

  const MAX_GUESTS = 10;
  /** Ennyit várunk a rendszeres játékosok listájára, mielőtt sima névsort mutatnánk. */
  const LIST_WAIT_MS = 2500;
  const STEP_LABEL = { 1: 'Jelenlét', 2: 'Vendégek', 3: 'Mentés' } as const;

  interface AdminEntry {
    present: boolean;
    guestCount: number;
    guestNames: string[];
  }

  // State
  let step = $state<1 | 2 | 3>(1);
  const dates = pastTuesdaysForDisplay(9);
  let selectedDate = $state<string>(initialDate());
  let dateMenuOpen = $state(false);
  let toast = $state<{ kind: 'success' | 'error'; msg: string } | null>(null);
  let saving = $state(false);

  // List of names: starts with MAIN_NAME_LIST, merged with Firestore members
  let nameList = $state<string[]>([...MAIN_NAME_LIST]);

  // Map state for entries
  const initialEntries: Record<string, AdminEntry> = {};
  for (const n of MAIN_NAME_LIST) {
    initialEntries[n] = { present: false, guestCount: 0, guestNames: [] };
  }
  let entries = $state<Record<string, AdminEntry>>(initialEntries);
  
  // Historical data for guests
  let historicalAll = $state<RawAttendance[]>([]);
  let historicalLoading = $state(false);

  // Derived / Computed
  let presentCount = $derived(Object.values(entries).filter((e) => e.present).length);
  let totalGuestCount = $derived(Object.values(entries).filter((e) => e.present).reduce((s, e) => s + e.guestCount, 0));
  let step1Valid = $derived(presentCount > 0);

  // Vendég nélkül nincs mit elnevezni, ezért a 2. lépés kimarad
  const steps = $derived<(1 | 2 | 3)[]>(totalGuestCount > 0 ? [1, 2, 3] : [1, 3]);

  // Gyakran járók elöl. Betöltés után nem rendezzük át, hogy ne csússzon el a
  // lista az ujj alatt.
  let listReady = $state(false);
  let regulars = $state<string[]>([]);
  const others = $derived(nameList.filter((n) => !regulars.includes(n)));

  const rowsToSave = $derived(buildRows());
  const unnamedGuestCount = $derived(presentCount + totalGuestCount - rowsToSave.length);
  
  let sortedDates = $derived([...dates].sort((a, b) => b.localeCompare(a)));

  /** Az Alkalmak oldalról érkezve (#/admin?date=…) az ott kiválasztott nap. */
  function initialDate(): string {
    const fromLink = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('date');
    return fromLink && dates.includes(fromLink) ? fromLink : dates[dates.length - 1] ?? '';
  }

  // Setup
  onMount(() => {
    // Tagok aszinkron betöltése Firestore-ból és összefésülése a névlistával (duplikációk nélkül)
    const membersLoaded = getAllMembers().then((members) => {
      const existingLower = new Set(nameList.map((n) => n.toLowerCase().trim()));
      const toAdd: string[] = [];
      for (const m of members) {
        const rawName = m.name?.trim();
        if (!rawName) continue;
        const lower = rawName.toLowerCase();
        // Duplikációk és teszt aliasok szűrése
        if (lower === 'gergely' && existingLower.has('gergely márki')) continue;
        if (lower === 'flóra takács' && existingLower.has('flóra')) continue;
        if (lower === 'flóra' && existingLower.has('flóra takács')) continue;
        if (!existingLower.has(lower)) {
          existingLower.add(lower);
          toAdd.push(rawName);
        }
      }
      if (toAdd.length > 0) {
        for (const n of toAdd) {
          if (!entries[n]) {
            entries[n] = { present: false, guestCount: 0, guestNames: [] };
          }
        }
        nameList = [...nameList, ...toAdd].sort((a, b) => a.localeCompare(b, 'hu'));
      }
    }).catch(() => {
      // offline vagy hiba esetén marad a hardcodolt MAIN_NAME_LIST
    });

    let recent = new Map<string, string[]>();
    const recentLoaded = getAttendeesByDates(dates).then((m) => { recent = m; }).catch(() => {});
    const timeout = new Promise((resolve) => setTimeout(resolve, LIST_WAIT_MS));
    void Promise.race([Promise.all([membersLoaded, recentLoaded]), timeout]).then(() => {
      regulars = regularPlayers(recent, nameList);
      listReady = true;
    });

    // Handle outside click for datepicker
    const handleOutsideClick = (e: MouseEvent) => {
      if (dateMenuOpen && !(e.target as Element).closest('#admin-datepicker')) {
        dateMenuOpen = false;
      }
    };
    const handleKeydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dateMenuOpen) {
        dateMenuOpen = false;
      }
    };
    
    document.addEventListener('click', handleOutsideClick);
    document.addEventListener('keydown', handleKeydown);
    return () => {
      document.removeEventListener('click', handleOutsideClick);
      document.removeEventListener('keydown', handleKeydown);
    };
  });

  function showToast(kind: 'success' | 'error', msg: string) {
    toast = { kind, msg };
    setTimeout(() => { if (toast?.msg === msg) toast = null; }, 2500);
  }

  async function ensureHistoricalLoaded() {
    if (historicalAll.length > 0 || historicalLoading) return;
    historicalLoading = true;
    try {
      historicalAll = await getAllAttendanceRecords();
    } catch {
      // ignore
    } finally {
      historicalLoading = false;
    }
  }

  // Actions
  function togglePresent(name: string, checked: boolean) {
    if (!entries[name]) {
      entries[name] = { present: false, guestCount: 0, guestNames: [] };
    }
    const e = entries[name];
    e.present = checked;
    if (!checked) {
      e.guestCount = 0;
      e.guestNames = [];
    }
  }

  function applyGuestCount(name: string, next: number) {
    if (!entries[name]) {
      entries[name] = { present: false, guestCount: 0, guestNames: [] };
    }
    const e = entries[name];
    if (!e.present && next > e.guestCount) {
      e.present = true;
    }
    if (!e.present) return;
    const clamped = Math.max(0, Math.min(MAX_GUESTS, next));
    if (clamped === e.guestCount) return;
    e.guestCount = clamped;
    while (e.guestNames.length < e.guestCount) e.guestNames.push('');
    e.guestNames.length = e.guestCount;
  }

  function handleGuestNameChange(name: string, idx: number, val: string, isCustom: boolean) {
    if (!entries[name]) {
      entries[name] = { present: false, guestCount: 0, guestNames: [] };
    }
    const e = entries[name];
    if (isCustom) {
      e.guestNames[idx] = val;
    } else {
      e.guestNames[idx] = val;
    }
  }

  /** A mentendő sorok. A név nélküli vendég kimarad, mert nincs kihez kötni. */
  function buildRows(): NewAttendanceRow[] {
    const rows: NewAttendanceRow[] = [];
    for (const name of nameList) {
      const e = entries[name];
      if (!e || !e.present) continue;
      rows.push({ name, status: 'Yes', event_date: selectedDate, mode: 'valós' });
      for (let i = 0; i < e.guestCount; i++) {
        const gName = (e.guestNames[i] ?? '').trim();
        if (gName) {
          rows.push({ name: `${name} - ${gName}`, status: 'Yes', event_date: selectedDate, mode: 'valós' });
        }
      }
    }
    return rows;
  }

  function goTo(next: 1 | 2 | 3) {
    step = next;
    if (next === 2) void ensureHistoricalLoaded();
    window.scrollTo(0, 0);
  }

  const nextStep = () => goTo(steps[steps.indexOf(step) + 1] ?? 3);
  const prevStep = () => goTo(steps[steps.indexOf(step) - 1] ?? 1);

  async function handleSave() {
    if (saving) return;
    saving = true;
    try {
      const rows = buildRows();
      const res = await registerAttendees(rows);
      const parts = [`✓ ${res.added} új jelenlét mentve`];
      if (res.alreadyPresent > 0) parts.push(`${res.alreadyPresent} már szerepelt`);
      if (res.clearedDeclines > 0) parts.push(`${res.clearedDeclines} korábbi lemondás törölve`);
      showToast('success', parts.join(' · '));
      
      // Reset
      goTo(1);
      for (const key in entries) {
        entries[key].present = false;
        entries[key].guestCount = 0;
        entries[key].guestNames = [];
      }
    } catch (err) {
      showToast('error', `Hiba: ${String(err)}`);
    } finally {
      saving = false;
    }
  }

  // Utils
  function diffDays(iso: string): number {
    const today = todayInHungary();
    const a = new Date(today + 'T12:00:00Z').getTime();
    const b = new Date(iso + 'T12:00:00Z').getTime();
    return Math.round((b - a) / 86400000);
  }

  function relativeLabel(iso: string): string | null {
    const d = diffDays(iso);
    if (d === 0) return 'Ma';
    if (d === 1) return 'Holnap';
    if (d === -1) return 'Tegnap';
    if (d > 1 && d <= 14) return `${d} nap múlva`;
    if (d < -1 && d >= -14) return `${-d} napja`;
    return null;
  }

  function getHistoricalGuests(host: string): string[] {
    const prefix = `${host} - `;
    const guests = new Set<string>();
    for (const r of historicalAll) {
      if (r.name.startsWith(prefix)) {
        const g = r.name.slice(prefix.length).trim();
        if (g) guests.add(g);
      }
    }
    return [...guests].sort((a, b) => a.localeCompare(b, 'hu'));
  }

  function nameInitials(name: string): string {
    const parts = name.trim().split(/\s+/);
    return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');
  }

  function avatarHue(name: string): number {
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) & 0xffffffff;
    return Math.abs(h) % 360;
  }
</script>

<div class="device relative">
  <Header currentPage="admin" />
  
  {#if authState.loading}
    <main class="px-5 pt-5">
      <div class="h-[420px] rounded-[22px] animate-pulse" style="background:var(--line)"></div>
    </main>
  {:else if !canRegister()}
    <main class="px-5 pt-5 pb-12">
      <EmptyState icon="🔒" title="A regisztráció most szünetel"
        text="A jelenlétet egyelőre az adminok rögzítik."
        action={{ label: 'Alkalmak megnyitása', href: '#/' }} />
    </main>
  {:else}
  <main id="admin-body">
    <div class="px-5 pt-5 pb-12 lg:px-6 lg:pt-5 space-y-4">
      
      <!-- Step Bar -->
      <div class="card flex items-center justify-between p-3 fade-up" style="border-radius:18px">
        {#each steps as n, i}
          <div class="flex items-center gap-2 {i < steps.length - 1 ? 'flex-1' : 'flex-none'}" aria-current={step === n ? 'step' : undefined}>
            <div class="w-7 h-7 rounded-full flex items-center justify-center text-[12px] font-bold flex-shrink-0"
                 style="background:{step >= n ? 'var(--accent)' : 'var(--bg-elev)'};color:{step >= n ? 'white' : 'var(--fg-3)'}">
              {i + 1}
            </div>
            <span class="text-[12px] font-medium" style="color:{step === n ? 'var(--fg-1)' : 'var(--fg-3)'}">{STEP_LABEL[n]}</span>
            {#if i < steps.length - 1}
              <div class="flex-1 h-[2px] mr-2" style="background:{step > n ? 'var(--accent)' : 'var(--line)'}"></div>
            {/if}
          </div>
        {/each}
      </div>

      {#if step === 1}
        <!-- Step 1: Dátum választó -->
        <div id="admin-datepicker" class="relative fade-up" style="z-index:20">
          <span class="eyebrow mb-1.5 block">Dátum</span>
          <button type="button" aria-expanded={dateMenuOpen} onclick={() => dateMenuOpen = !dateMenuOpen}
            class="card w-full flex items-center gap-3 px-3.5 py-3 transition-colors hover:bg-[color:var(--bg-elev)]"
            style="border-radius:14px;border-color:{dateMenuOpen ? 'var(--accent)' : 'var(--line-strong)'}">
            <div class="rounded-xl flex items-center justify-center flex-shrink-0"
                 style="width:42px;height:42px;background:color-mix(in oklab, var(--accent) 14%, transparent)">
              <div class="flex flex-col items-center leading-none">
                <span class="text-[11px] font-bold uppercase tracking-widest" style="color:var(--accent-ink)">{formatMonthShortHu(selectedDate)}</span>
                <span class="font-mono-tnum font-bold text-[16px] mt-0.5" style="color:var(--accent-ink)">{dayOf(selectedDate)}</span>
              </div>
            </div>
            <div class="flex-1 min-w-0 text-left">
              <p class="text-[14px] font-semibold text-fg-1 truncate">{formatDateHuLong(selectedDate)}</p>
              {#if true}
              {@const relLabel = relativeLabel(selectedDate)}
              {#if relLabel}
                <p class="text-[12px] font-medium mt-0.5" style="color:var(--accent-ink)">{relLabel}</p>
              {:else}
                <p class="text-[12px] text-fg-3 mt-0.5">Válassz másikat ha kell</p>
              {/if}
              {/if}
            </div>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
                 style="color:var(--fg-3);flex:none;transition:transform 200ms;transform:rotate({dateMenuOpen ? '180deg' : '0deg'})">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>

          {#if dateMenuOpen}
            <div class="card overflow-hidden"
              style="position:absolute;top:calc(100% + 6px);left:0;right:0;border-radius:14px;box-shadow:var(--shadow-lg);max-height:340px;overflow-y:auto;animation:fadeUp 160ms ease both">
              {#each sortedDates as d}
                {@const isSel = d === selectedDate}
                {@const rel = relativeLabel(d)}
                {@const longParts = formatDateHuLong(d).split(',')}
                {@const yearPart = longParts[0]?.split('.')[0]?.trim() ?? ''}
                {@const weekday = longParts[1]?.trim() ?? 'kedd'}
                <button type="button" onclick={() => { selectedDate = d; dateMenuOpen = false; }}
                  class="w-full flex items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover-bg-accent-light"
                  style="{isSel ? 'background:var(--accent);' : ''}color:{isSel ? '#fff' : 'inherit'};{isSel ? '' : 'border-top:1px solid var(--line);'}">
                  <div class="flex flex-col items-center flex-shrink-0" style="min-width:34px">
                    <span class="text-[11px] font-semibold uppercase tracking-widest"
                          style="color:{isSel ? 'rgba(255,255,255,0.85)' : 'var(--fg-3)'}">{formatMonthShortHu(d)}</span>
                    <span class="font-mono-tnum font-semibold text-[19px] leading-tight"
                          style="color:{isSel ? '#fff' : 'var(--fg-1)'}">{dayOf(d)}</span>
                  </div>
                  <div class="flex-1 min-w-0">
                    <p class="text-[12.5px] font-semibold leading-tight" style="color:{isSel ? '#fff' : 'var(--fg-1)'}">{weekday}</p>
                    <p class="text-[12px] font-mono-tnum mt-0.5" style="color:{isSel ? 'rgba(255,255,255,0.75)' : 'var(--fg-3)'}">{yearPart}</p>
                  </div>
                  {#if rel}
                    <span class="text-[12px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0"
                          style="background:{isSel ? 'rgba(255,255,255,0.18)' : 'color-mix(in oklab,var(--accent) 14%,transparent)'};color:{isSel ? '#fff' : 'var(--accent-ink)'}">{rel}</span>
                  {/if}
                  {#if isSel}
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" style="flex:none"><polyline points="20 6 9 17 4 12"/></svg>
                  {/if}
                </button>
              {/each}
            </div>
          {/if}
        </div>

        <!-- Tagok -->
        {#if listReady}
          <div class="card overflow-hidden fade-up" style="border-radius:22px">
            {#if regulars.length > 0}
              {@render group('Gyakran jönnek', regulars, true)}
              {@render group('Többiek', others, false)}
            {:else}
              {@render group('Tagok', nameList, true)}
            {/if}
          </div>
        {:else}
          <div class="h-[420px] rounded-[22px] animate-pulse" style="background:var(--line)"></div>
        {/if}

      {:else if step === 2}
        <!-- Step 2: Vendégek nevei -->
        {@const hostsWithGuests = nameList.filter(n => { const e = entries[n]; return e && e.present && e.guestCount > 0; })}
        
        {#if hostsWithGuests.length === 0}
          <div class="card-soft p-6 text-center fade-up" style="border-radius:22px">
            <div class="text-3xl mb-2">✨</div>
            <p class="text-[14px] font-semibold text-fg-1">Nincsenek vendégek</p>
            <p class="text-[12px] text-fg-3 mt-1">Mehetünk tovább az összesítésre.</p>
          </div>
        {:else}
          <div class="space-y-3">
            {#each hostsWithGuests as host}
              {@const entry = entries[host]!}
              {@const history = getHistoricalGuests(host)}
              {@const hue = avatarHue(host)}
              {@const initials = nameInitials(host)}
              <div class="card p-4 fade-up">
                <div class="flex items-center gap-2.5 mb-3">
                  <div class="rounded-full flex items-center justify-center flex-shrink-0 font-semibold text-[12px]"
                       style="width:28px;height:28px;background:linear-gradient(135deg,hsl({hue} 80% 88%) 0%,hsl({(hue+30)%360} 75% 78%) 100%);color:hsl({hue} 60% 30%)">
                    {initials}
                  </div>
                  <p class="text-[14px] font-semibold text-fg-1 flex-1 min-w-0 truncate">{host} vendégei ({entry.guestCount})</p>
                </div>
                <div class="space-y-2.5">
                  {#each Array(entry.guestCount) as _, i}
                    {@const current = entry.guestNames[i] ?? ''}
                    {@const inHistory = history.includes(current)}
                    {@const sel = inHistory ? current : current ? '__custom' : ''}
                    <div class="space-y-1.5">
                      <label class="block">
                        <span class="text-[12px] font-semibold text-fg-3 uppercase tracking-wider">{i + 1}. vendég</span>
                        <select class="select-native mt-1 w-full rounded-[10px] border px-2.5 py-2 text-[13px] focus:outline-none"
                          style="border-color:var(--line-strong);background:var(--bg-card)"
                          value={sel} onchange={(e) => {
                            const val = e.currentTarget.value;
                            if (val !== '__custom' && val !== '') {
                              handleGuestNameChange(host, i, val, false);
                            } else {
                              // If custom selected, keep current value but show input
                              handleGuestNameChange(host, i, current, true);
                            }
                          }}>
                          <option value="">— Új név írása —</option>
                          {#each history as h}
                            <option value={h}>{h}</option>
                          {/each}
                          <option value="__custom">— Egyéni név —</option>
                        </select>
                      </label>
                      <input class="w-full rounded-[10px] border px-2.5 py-2 text-[13px] focus:outline-none {sel === '__custom' || (sel === '' && !inHistory && current) || sel === '' ? '' : 'hidden'}"
                        style="border-color:var(--line-strong);background:var(--bg-card)"
                        type="text" value={inHistory ? '' : current} placeholder="Vendég neve…"
                        oninput={(e) => handleGuestNameChange(host, i, e.currentTarget.value, true)} />
                    </div>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        {/if}

      {:else if step === 3}
        <!-- Step 3: Mentés -->
        {@const presentList = nameList.filter((n) => entries[n]?.present)}
        <div class="card p-4 fade-up">
          <p class="eyebrow mb-1">Dátum</p>
          <p class="text-[16px] font-semibold text-fg-1">{formatDateHuLong(selectedDate)}</p>
          <p class="text-[12px] text-fg-3 mt-2">
            <span class="font-mono-tnum font-semibold text-fg-1">{rowsToSave.length}</span> rekord kerül mentésre
          </p>
          {#if unnamedGuestCount > 0}
            <p class="text-[13px] font-medium mt-2" style="color:var(--warn-ink)">
              {unnamedGuestCount} vendégnek nincs neve, ezért ő nem kerül mentésre.
              <button type="button" class="font-semibold underline underline-offset-2" onclick={prevStep}>Név megadása</button>
            </p>
          {/if}
        </div>

        <div class="card overflow-hidden fade-up" style="border-radius:22px">
          <div class="px-4 py-3" style="border-bottom:1px solid var(--line)">
            <span class="eyebrow">Összesítés</span>
          </div>
          <ul>
            {#each presentList as name}
              {@const entry = entries[name]!}
              {@const initials = nameInitials(name)}
              {@const hue = avatarHue(name)}
              {@const validGuests = entry.guestNames.slice(0, entry.guestCount).filter(g => g.trim())}
              <li class="px-4 py-2.5" style="border-top:1px solid var(--line)">
                <div class="flex items-center gap-2.5">
                  <div class="rounded-full flex items-center justify-center flex-shrink-0 font-semibold text-[12px]"
                       style="width:28px;height:28px;background:linear-gradient(135deg,hsl({hue} 80% 88%) 0%,hsl({(hue+30)%360} 75% 78%) 100%);color:hsl({hue} 60% 30%)">
                    {initials}
                  </div>
                  <span class="text-[13px] font-semibold text-fg-1">{name}</span>
                </div>
                {#if validGuests.length > 0}
                  <ul class="mt-1.5 space-y-0.5">
                    {#each validGuests as g}
                      <li class="text-[12px] text-fg-2 ml-9">↳ {g.trim()}</li>
                    {/each}
                  </ul>
                {/if}
              </li>
            {/each}
          </ul>
        </div>
      {/if}
      
    </div>

    <!-- Mindig látszó alsó sáv: hány fő van bejelölve, és a következő lépés -->
    <div class="action-bar">
      {#if step > 1}
        <button type="button" class="bar-btn" disabled={saving} onclick={prevStep}>Vissza</button>
      {/if}
      <p class="flex-1 min-w-0 text-[14px] leading-tight text-fg-1" aria-live="polite">
        {#if presentCount > 0}
          <strong class="font-semibold whitespace-nowrap">{presentCount} fő</strong>
          {#if totalGuestCount > 0}<span class="whitespace-nowrap">+ {totalGuestCount} vendég</span>{/if}
        {:else}
          <span class="text-fg-3">Jelöld be, ki volt ott</span>
        {/if}
      </p>
      {#if step === 3}
        <button type="button" class="bar-btn bar-btn-main" disabled={saving} onclick={handleSave}>{saving ? 'Mentés…' : 'Mentés'}</button>
      {:else}
        <button type="button" class="bar-btn bar-btn-main" disabled={!step1Valid} onclick={nextStep}>Tovább</button>
      {/if}
    </div>
  </main>
  {/if}

  <!-- Toast -->
  {#if toast}
    <div class="fixed left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full shadow-lg text-[12.5px] font-semibold fade-up transition-all"
      style="bottom:calc(88px + env(safe-area-inset-bottom)); {toast.kind === 'success' ? 'background:color-mix(in oklab,#10b981 14%,var(--bg-card));border:1px solid color-mix(in oklab,#10b981 30%,var(--line));color:var(--accent-ink)' : 'background:color-mix(in oklab,var(--danger) 14%,var(--bg-card));border:1px solid color-mix(in oklab,var(--danger) 30%,var(--line));color:var(--danger-ink)'}">
      {toast.msg}
    </div>
  {/if}
</div>

{#snippet group(title: string, names: string[], first: boolean)}
  <div class="px-4 py-3 flex items-center justify-between" style={first ? '' : 'border-top:1px solid var(--line);background:var(--bg-elev)'}>
    <h2 class="eyebrow">{title}</h2>
    {#if first}<span class="eyebrow">Plusz ember</span>{/if}
  </div>
  <ul>
    {#each names as name (name)}
      {@const entry = entries[name] ?? { present: false, guestCount: 0, guestNames: [] }}
      {@const hue = avatarHue(name)}
      {@const initials = nameInitials(name)}
      <li class="flex items-center gap-3 px-4 py-2.5" style="border-top:1px solid var(--line)">
        <label class="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
          <input type="checkbox" checked={entry.present} onchange={(e) => togglePresent(name, e.currentTarget.checked)} class="w-5 h-5 rounded flex-shrink-0" style="accent-color:var(--accent)" />
          <div class="rounded-full flex items-center justify-center flex-shrink-0 font-semibold text-[12px]"
               style="width:30px;height:30px;background:linear-gradient(135deg,hsl({hue} 80% 88%) 0%,hsl({(hue+30)%360} 75% 78%) 100%);color:hsl({hue} 60% 30%)">
            {initials}
          </div>
          <span class="min-w-0 text-[14px] leading-tight font-medium text-fg-1 break-words">{name}</span>
        </label>
        
        <div class="admin-guest-stepper inline-flex items-center select-none {entry.guestCount > 0 ? 'is-active' : ''}"
             style="{entry.present ? '' : 'opacity:0.4;filter:saturate(0);transition:all 0.2s'}">
          <button type="button" aria-label="Vendég csökkentése" class="stepper-btn {entry.guestCount <= 0 ? 'is-disabled' : ''}" disabled={entry.guestCount <= 0} onclick={() => applyGuestCount(name, entry.guestCount - 1)}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 8h8"/>
            </svg>
          </button>
          <div class="stepper-num font-mono-tnum num-display">{entry.guestCount}</div>
          <button type="button" aria-label="Vendég növelése" class="stepper-btn {entry.guestCount >= MAX_GUESTS ? 'is-disabled' : ''}" disabled={entry.guestCount >= MAX_GUESTS} onclick={() => applyGuestCount(name, entry.guestCount + 1)}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 8h8M8 4v8"/>
            </svg>
          </button>
        </div>
      </li>
    {/each}
  </ul>
{/snippet}

<style>
  /* Rövid tartalomnál is a képernyő alján legyen a sáv (a --rail-top a fejléc + rés) */
  #admin-body {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: calc(100dvh - var(--rail-top) + 15px);
  }
  @media (min-width: 640px) and (max-width: 1023px) {
    #admin-body { min-height: calc(100dvh - var(--rail-top) - 41px); }
  }

  .action-bar {
    position: sticky;
    bottom: 0;
    z-index: 15;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 20px calc(12px + env(safe-area-inset-bottom));
    background: var(--bg-card);
    border-top: 1px solid var(--line);
    box-shadow: 0 -8px 24px -16px rgba(20, 20, 20, 0.25);
  }
  .bar-btn {
    flex: none;
    min-height: 44px;
    padding: 0 20px;
    border-radius: 9999px;
    border: 1px solid var(--line-strong);
    background: var(--bg-elev);
    color: var(--fg-1);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .bar-btn-main { padding: 0 26px; border-color: var(--accent); background: var(--accent); color: #fff; }
  .bar-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .bar-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>

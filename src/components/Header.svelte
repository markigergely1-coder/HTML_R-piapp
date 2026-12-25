<script lang="ts">
  import { authState, signIn, signOut } from '../lib/auth.svelte';
  import { canRegister } from '../lib/registration';
  import { getInitials } from '../lib/avatar';
  import { getCurrentTheme, toggleTheme } from '../lib/theme';

  export type PageKey =
    | 'overview'
    | 'profile'
    | 'me'
    | 'database'
    | 'yearly'
    | 'qr'
    | 'admin'
    | 'members'
    | 'accounting'
    | 'payments'
    | 'settings'
    | 'diagnostics';

  interface TabDef {
    key: PageKey;
    label: string;
    href: string;
    visibility: 'always' | 'authed' | 'editor' | 'admin' | 'transient' | 'registrar';
  }

  const TABS: TabDef[] = [
    { key: 'me',          label: 'Jelenlét',    href: '#/me',          visibility: 'authed' },
    { key: 'overview',    label: 'Alkalmak',    href: '#/',            visibility: 'always' },
    { key: 'admin',       label: 'Regisztráció', href: '#/admin',       visibility: 'registrar' },
    { key: 'profile',     label: 'Profil',      href: '#/profile',     visibility: 'transient' },
    { key: 'database',    label: 'Adatbázis',   href: '#/database',    visibility: 'editor' },
    { key: 'yearly',      label: 'Statisztikák',href: '#/yearly',      visibility: 'editor' },
    { key: 'qr',          label: 'QR check-in', href: '#/qr',          visibility: 'admin' },
    { key: 'members',     label: 'Tagok',       href: '#/members',     visibility: 'editor' },
    { key: 'accounting',  label: 'Elszámolás',  href: '#/accounting',  visibility: 'admin' },
    { key: 'payments',    label: 'Befizetések', href: '#/payments',    visibility: 'admin' },
    { key: 'settings',    label: 'Beállítások', href: '#/settings',    visibility: 'admin' },
    { key: 'diagnostics', label: 'Diagnosztika',href: '#/diagnostics', visibility: 'admin' },
  ];

  /** Admin menü: az összes oldal témák szerint (a TABS sorrendjétől függetlenül). */
  const MENU_GROUPS: { title: string; keys: PageKey[] }[] = [
    { title: 'Edzés',    keys: ['me', 'overview', 'admin', 'qr'] },
    { title: 'Csapat',   keys: ['members', 'database', 'yearly'] },
    { title: 'Pénzügy',  keys: ['accounting', 'payments'] },
    { title: 'Rendszer', keys: ['settings', 'diagnostics'] },
  ];

  /** 24×24-es vonalas ikonok (path adat). */
  const ICONS: Partial<Record<PageKey, string>> = {
    me:          'M9 11l3 3 8-8M20 12v6a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h9',
    overview:    'M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM4 10h16M8 3v4M16 3v4',
    admin:       'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21v-1a6 6 0 016-6h2a6 6 0 016 6v1M19 8v6M16 11h6',
    qr:          'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v2M14 20h2M20 20v-.01',
    members:     'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21v-1a6 6 0 016-6h2a6 6 0 016 6v1M16 3.2a4 4 0 010 7.6M22 21v-1a6 6 0 00-4-5.6',
    database:    'M12 9c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    yearly:      'M4 20h16M7 16v-5M12 16V5M17 16V9',
    accounting:  'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
    payments:    'M4 6h16a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V7a1 1 0 011-1zM3 10h18M7 15h3',
    settings:    'M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 100-4 2 2 0 000 4zM9 19a2 2 0 100-4 2 2 0 000 4z',
    diagnostics: 'M3 12h4l3-8 4 16 3-8h4',
  };

  const tabOf = (key: PageKey) => TABS.find((t) => t.key === key)!;

  let { currentPage = 'overview' }: { currentPage?: PageKey } = $props();

  let isDark = $state(getCurrentTheme() === 'dark');

  const isLoggedIn = $derived(!!authState.user);
  const isAdmin = $derived(authState.isAdmin);
  const isEditor = $derived(authState.isEditor);

  const pageLabel = $derived(tabOf(currentPage).label);

  // Az admin a tabsor helyett lenyíló menüt kap. A belépés ellenőrzése alatt a
  // legutóbbi állapotot mutatjuk, hogy a fejléc ne ugorjon (csak megjelenés, nem jog).
  const NAV_HINT_KEY = 'ropi-admin-nav';
  function readNavHint(): boolean {
    try { return localStorage.getItem(NAV_HINT_KEY) === '1'; } catch { return false; }
  }
  const navHint = readNavHint();
  const useMenu = $derived(authState.loading ? navHint : isAdmin);

  $effect(() => {
    if (authState.loading) return;
    try {
      if (isAdmin) localStorage.setItem(NAV_HINT_KEY, '1');
      else localStorage.removeItem(NAV_HINT_KEY);
    } catch { /* ignore */ }
  });

  let menuOpen = $state(false);
  let headerEl: HTMLElement | undefined = $state();
  let menuButton: HTMLButtonElement | undefined = $state();

  function handleKeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !menuOpen) return;
    menuOpen = false;
    menuButton?.focus();
  }

  /** Tabbal kilépve a fejlécből a menü becsukódik. */
  function handleFocusOut(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (menuOpen && next && !headerEl?.contains(next)) menuOpen = false;
  }

  const visibleTabs = $derived(TABS.filter((t) => {
    if (t.visibility === 'always') return true;
    if (t.visibility === 'transient') return t.key === currentPage;
    if (t.visibility === 'authed') return isLoggedIn;
    if (t.visibility === 'editor') return isEditor;
    if (t.visibility === 'admin') return isAdmin;
    if (t.visibility === 'registrar') return canRegister();
    return false;
  }));

  function handleSignIn() {
    signIn().catch(e => console.warn('Sign-in failed:', e));
  }

  function handleSignOut() {
    signOut().catch(e => console.warn('Sign-out failed:', e));
  }

  function handleToggleTheme() {
    toggleTheme();
    isDark = getCurrentTheme() === 'dark';
  }

  let scroller: HTMLElement | undefined = $state();

  $effect(() => {
    if (scroller && currentPage) {
      const activeLink = scroller.querySelector(`a[href="${TABS.find(t => t.key === currentPage)?.href}"]`) as HTMLElement;
      if (activeLink) {
        requestAnimationFrame(() => {
          const targetLeft = activeLink.offsetLeft - (scroller!.offsetWidth - activeLink.offsetWidth) / 2;
          scroller!.scrollTo({ left: Math.max(0, targetLeft), behavior: 'instant' });
        });
      }
    }
  });
</script>

<svelte:window onkeydown={handleKeydown} />

{#if useMenu && menuOpen}
  <!-- Az Esc és a menügomb is bezárja; ez csak a mellé kattintás -->
  <div class="page-menu-scrim" aria-hidden="true" onclick={() => (menuOpen = false)}></div>
{/if}

<div class={['glass sticky top-0 z-30', useMenu && 'has-page-menu', useMenu && menuOpen && 'is-open']} bind:this={headerEl} onfocusout={handleFocusOut}>
  <div class="px-5 py-3 flex items-center justify-between gap-3">
    <div class="flex items-center gap-2.5 min-w-0">
    <a href="#/" class={['flex-none flex items-center gap-2.5 no-underline', useMenu && 'max-[359px]:hidden']} style="color:inherit;text-decoration:none" aria-label="Főoldal">
      <div class="w-8 h-8 rounded-[10px] flex items-center justify-center relative overflow-hidden"
           style="background: linear-gradient(135deg, var(--accent) 0%, #14b8a6 100%)">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="1.5">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12c4.5-1.5 13.5-1.5 18 0" />
          <path d="M12 3c-2.5 4.5-2.5 13.5 0 18" />
          <path d="M12 3c2.5 4.5 2.5 13.5 0 18" />
        </svg>
      </div>
      {#if !useMenu}
        <div class="flex flex-col leading-none">
          <span class="text-[15px] font-semibold tracking-tight text-fg-1">Röpi</span>
          <span class="eyebrow mt-0.5">{pageLabel}</span>
        </div>
      {/if}
    </a>
    {#if useMenu}
      <button type="button" class="page-menu-trigger" bind:this={menuButton}
        aria-expanded={menuOpen} aria-controls="page-menu" aria-label="Oldalak menü, most: {pageLabel}"
        onclick={() => (menuOpen = !menuOpen)}>
        <span class="truncate">{pageLabel}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6"/>
        </svg>
      </button>
      {#if menuOpen}
        <nav id="page-menu" class="page-menu" aria-label="Oldalak">
          {#each MENU_GROUPS as g}
            <section>
              <h2>{g.title}</h2>
              <ul>
                {#each g.keys.map(tabOf) as t}
                  <li>
                    <a href={t.href} aria-current={t.key === currentPage ? 'page' : undefined} onclick={() => (menuOpen = false)}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d={ICONS[t.key]}/>
                      </svg>
                      {t.label}
                    </a>
                  </li>
                {/each}
              </ul>
            </section>
          {/each}
        </nav>
      {/if}
    {/if}
    </div>
    <div class="flex items-center gap-2">
      <button type="button" onclick={handleToggleTheme}
        class="w-8 h-8 rounded-full flex items-center justify-center transition-colors"
        style="background:var(--bg-elev);color:var(--fg-2);border:1px solid var(--line)"
        title={isDark ? 'Világos mód' : 'Sötét mód'} aria-label={isDark ? 'Világos mód' : 'Sötét mód'}>
        {#if isDark}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="4"/>
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>
          </svg>
        {:else}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z"/>
          </svg>
        {/if}
      </button>

      {#if authState.loading}
        <div class="w-8 h-8 rounded-full animate-pulse" style="background:var(--line)"></div>
      {:else if !authState.user}
        <button onclick={handleSignIn}
          class="px-3 py-1.5 rounded-lg text-white text-[12px] font-semibold transition-colors"
          style="background:var(--accent)">
          Bejelentkezés
        </button>
      {:else}
        <div class="flex items-center gap-2 relative">
          <a href="#/me" class="relative no-underline" title="Saját — {authState.user.displayName || authState.user.email || '?'}" aria-label="Saját oldal">
            <div class="w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-semibold transition-transform hover:scale-105"
                 style="background:color-mix(in oklab, var(--accent) 16%, transparent); color:var(--accent-ink)">
              {getInitials(authState.user.displayName || authState.user.email || '?')}
            </div>
            {#if authState.isAdmin}
              <span class="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500" style="border:2px solid var(--bg-card)" title="Admin"></span>
            {/if}
          </a>
          <button onclick={handleSignOut}
            class="text-[12px] font-medium text-fg-2 hover:text-fg-1 transition-colors">
            Kilépés
          </button>
        </div>
      {/if}
    </div>
  </div>
  {#if !useMenu}
  <nav class="-mt-1">
    <div bind:this={scroller} class="flex gap-1 overflow-x-auto no-scrollbar px-3 pb-0.5">
      {#each visibleTabs as t}
        <a href={t.href}
           class="flex-none px-3 py-2.5 text-[13px] font-medium relative whitespace-nowrap"
           style="color: {t.key === currentPage ? 'var(--fg-1)' : 'var(--fg-3)'}">
          {t.label}
          {#if t.key === currentPage}
            <span class="absolute left-3 right-3 bottom-0 h-[2px] rounded-full" style="background:var(--accent)"></span>
          {/if}
        </a>
      {/each}
    </div>
  </nav>
  {/if}
</div>

<style>
  .page-menu-trigger {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 40px;
    padding: 0 12px 0 14px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--bg-card);
    color: var(--fg-1);
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.01em;
    cursor: pointer;
    transition: border-color 160ms ease;
  }
  .page-menu-trigger:hover,
  .page-menu-trigger[aria-expanded='true'] { border-color: var(--accent); }
  .page-menu-trigger svg {
    flex: none;
    color: var(--accent);
    transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .page-menu-trigger[aria-expanded='true'] svg { transform: rotate(180deg); }

  /* Nyitva a fejléc és a menü egyetlen, tömör lap */
  .is-open { background: var(--bg-card); border-bottom-color: transparent; }

  /* A fejléc alól nyílik le, teljes szélességben — mintha a fejléc nőne meg. */
  .page-menu {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px 8px;
    padding: 14px 12px 18px;
    max-height: calc(100dvh - 64px);
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--bg-card);
    border-bottom: 1px solid var(--line-strong);
    border-radius: 0 0 22px 22px;
    box-shadow: var(--shadow-lg);
    /* Az árnyék ne vetüljön rá a fejlécre */
    clip-path: inset(0 -60px -60px);
    animation: unfold 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  @keyframes unfold {
    from { clip-path: inset(0 -60px 100%); }
    to   { clip-path: inset(0 -60px -60px); }
  }
  .page-menu h2 {
    margin: 0 0 4px;
    padding: 0 10px;
    font-size: 13px;
    font-weight: 500;
    color: var(--fg-2);
  }
  .page-menu ul { margin: 0; padding: 0; list-style: none; }
  .page-menu a {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 0 10px;
    border-radius: 12px;
    font-size: 15px;
    font-weight: 500;
    color: var(--fg-1);
    text-decoration: none;
  }
  .page-menu a svg { flex: none; color: var(--fg-2); }
  .page-menu a:hover { background: var(--bg-elev); }
  .page-menu a[aria-current='page'] { background: var(--accent); color: #fff; }
  .page-menu a[aria-current='page'] svg { color: inherit; }

  .page-menu-trigger:focus-visible,
  .page-menu a:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .page-menu-scrim {
    position: fixed;
    inset: 0;
    z-index: 25;
    background: rgba(15, 12, 10, 0.32);
    animation: scrim 220ms ease;
  }
  @keyframes scrim { from { opacity: 0; } }

  @media (min-width: 1024px) {
    .page-menu {
      grid-template-columns: repeat(4, minmax(0, 210px));
      gap: 16px;
      padding: 18px 20px 24px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .page-menu, .page-menu-scrim { animation: none; }
    .page-menu-trigger svg { transition: none; }
  }
</style>

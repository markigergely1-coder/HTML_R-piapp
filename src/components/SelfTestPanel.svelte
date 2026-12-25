<script lang="ts">
  import { TESTS, groupTests, runSelfTest, type SelfTest, type TestResult } from '../lib/selfTests';

  const groups = groupTests(TESTS);
  const autoTests = TESTS.filter((t) => !t.manual);

  let results = $state<Record<string, TestResult>>({});
  let running = $state(false);
  let progress = $state({ done: 0, total: 0 });
  let onlyProblems = $state(false);
  let copied = $state(false);
  let lastRunAt = $state<string | null>(null);

  const counts = $derived.by(() => {
    const c = { pass: 0, fail: 0, skip: 0 };
    for (const r of Object.values(results)) {
      if (r.status === 'pass' || r.status === 'fail' || r.status === 'skip') c[r.status]++;
    }
    return c;
  });

  async function runOne(t: SelfTest) {
    if (t.manual && !confirm(`${t.name}\n\n${t.description}\n\nBiztosan futtatod?`)) return;
    results[t.id] = { status: 'running' };
    results[t.id] = await runSelfTest(t);
  }

  async function runMany(list: SelfTest[]) {
    if (running) return;
    running = true;
    progress = { done: 0, total: list.length };
    for (const t of list) results[t.id] = { status: 'idle' };
    try {
      for (const t of list) {
        results[t.id] = { status: 'running' };
        results[t.id] = await runSelfTest(t);
        progress.done++;
      }
      lastRunAt = new Date().toLocaleTimeString('hu-HU');
    } finally {
      running = false;
    }
  }

  function visible(t: SelfTest): boolean {
    if (!onlyProblems) return true;
    const s = results[t.id]?.status;
    return s === 'fail' || s === 'skip';
  }

  async function copyReport() {
    const lines = [`Röpi App ön-teszt — ${new Date().toLocaleString('hu-HU')}`, `✓ ${counts.pass}  ✗ ${counts.fail}  – ${counts.skip}`, ''];
    for (const g of groups) {
      lines.push(`[${g.group}]`);
      for (const t of g.tests) {
        const r = results[t.id];
        const mark = !r || r.status === 'idle' ? '·' : r.status === 'pass' ? '✓' : r.status === 'fail' ? '✗' : r.status === 'skip' ? '–' : '…';
        lines.push(`  ${mark} ${t.name}${r?.detail ? ` — ${r.detail}` : ''}${r?.ms !== undefined ? ` (${r.ms} ms)` : ''}`);
      }
    }
    await navigator.clipboard.writeText(lines.join('\n'));
    copied = true;
    setTimeout(() => (copied = false), 1800);
  }

  const STYLE = {
    pass: { icon: '✓', bg: 'color-mix(in oklab,#10b981 14%,transparent)', fg: 'var(--accent-ink)' },
    fail: { icon: '✗', bg: 'color-mix(in oklab,var(--danger) 14%,transparent)', fg: 'var(--danger)' },
    skip: { icon: '–', bg: 'color-mix(in oklab,#f59e0b 14%,transparent)', fg: 'var(--warn-ink)' },
    running: { icon: '…', bg: 'color-mix(in oklab,var(--accent) 14%,transparent)', fg: 'var(--accent-ink)' },
    idle: { icon: '·', bg: 'var(--bg-elev)', fg: 'var(--fg-3)' },
  } as const;
</script>

<div class="px-5 pt-5 pb-12 lg:px-6 space-y-3">
  <!-- Összesítő -->
  <section class="card p-4 fade-up" style="border-radius:22px">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p class="eyebrow">Ön-teszt</p>
        <p class="text-[17px] font-semibold text-fg-1">Az app élő ellenőrzése</p>
        <p class="text-[12px] text-fg-3 mt-0.5">
          {autoTests.length} automatikus + {TESTS.length - autoTests.length} kézi teszt. Az adatokon nem változtat.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" onclick={() => runMany(autoTests)} disabled={running}
          class="px-4 py-2.5 rounded-full text-[13px] font-semibold text-white {running ? 'opacity-60 cursor-not-allowed' : ''}"
          style="background:var(--accent)">
          {running ? `Fut… ${progress.done}/${progress.total}` : '▶ Összes futtatása'}
        </button>
        <button type="button" onclick={copyReport} disabled={Object.keys(results).length === 0}
          class="px-3.5 py-2.5 rounded-full text-[12px] font-semibold"
          style="background:var(--bg-elev);color:var(--fg-2);border:1px solid var(--line)">
          {copied ? '✓ Másolva' : 'Jelentés másolása'}
        </button>
      </div>
    </div>

    {#if running}
      <div class="mt-3 h-1.5 rounded-full overflow-hidden" style="background:var(--line)">
        <div class="h-full transition-all" style="width:{(progress.done / Math.max(1, progress.total)) * 100}%;background:var(--accent)"></div>
      </div>
    {/if}

    {#if counts.pass + counts.fail + counts.skip > 0}
      <div class="mt-3 flex flex-wrap items-center gap-2 text-[12px] font-semibold">
        <span class="px-2.5 py-1 rounded-full" style="background:{STYLE.pass.bg};color:{STYLE.pass.fg}">✓ {counts.pass} sikeres</span>
        <span class="px-2.5 py-1 rounded-full" style="background:{STYLE.fail.bg};color:{STYLE.fail.fg}">✗ {counts.fail} hibás</span>
        <span class="px-2.5 py-1 rounded-full" style="background:{STYLE.skip.bg};color:{STYLE.skip.fg}">– {counts.skip} kihagyva</span>
        {#if lastRunAt}<span class="text-fg-3 font-normal">utolsó futás: {lastRunAt}</span>{/if}
        <label class="ml-auto flex items-center gap-1.5 font-medium text-fg-2 cursor-pointer">
          <input type="checkbox" bind:checked={onlyProblems} /> Csak a hibás / kihagyott
        </label>
      </div>
    {/if}
  </section>

  <!-- Csoportok -->
  <div class="grid gap-3 lg:grid-cols-2 lg:items-start">
    {#each groups as g}
      {@const shown = g.tests.filter(visible)}
      {#if shown.length > 0}
        <section class="card overflow-hidden fade-up" style="border-radius:20px">
          <div class="px-4 py-2.5 flex items-center justify-between gap-2" style="border-bottom:1px solid var(--line)">
            <span class="eyebrow">{g.group}</span>
            <button type="button" onclick={() => runMany(g.tests.filter((t) => !t.manual))} disabled={running}
              class="text-[12px] font-semibold px-2.5 py-1 rounded-full {running ? 'opacity-50' : ''}"
              style="background:var(--bg-elev);color:var(--fg-2)">▶ Csoport</button>
          </div>
          <ul>
            {#each shown as t, i}
              {@const r = results[t.id]}
              {@const st = STYLE[r?.status ?? 'idle']}
              <li class="px-4 py-2.5 flex gap-3 items-start" style="{i === 0 ? '' : 'border-top:1px solid var(--line);'}">
                <span class="w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-[12px] font-bold mt-0.5 {r?.status === 'running' ? 'animate-pulse' : ''}"
                  style="background:{st.bg};color:{st.fg}" title={r?.status ?? 'nem futott'}>{st.icon}</span>
                <div class="flex-1 min-w-0">
                  <p class="text-[13px] font-semibold text-fg-1">
                    {t.name}
                    {#if t.manual}<span class="ml-1 text-[12px] font-semibold px-1.5 py-0.5 rounded" style="background:color-mix(in oklab,#f59e0b 16%,transparent);color:var(--warn-ink)">kézi · valódi küldés</span>{/if}
                  </p>
                  <p class="text-[12px] text-fg-3 leading-snug">{t.description}</p>
                  {#if r?.detail}
                    <p class="text-[12px] mt-1 font-mono-tnum break-words" style="color:{r.status === 'fail' ? 'var(--danger)' : r.status === 'skip' ? 'var(--warn-ink)' : 'var(--fg-2)'}">{r.detail}</p>
                  {/if}
                </div>
                <div class="flex flex-col items-end gap-1 flex-shrink-0">
                  <button type="button" onclick={() => runOne(t)} disabled={running || r?.status === 'running'}
                    class="text-[12px] font-semibold px-2.5 py-1 rounded-full"
                    style="background:{t.manual ? 'color-mix(in oklab,#f59e0b 14%,transparent)' : 'color-mix(in oklab,var(--accent) 14%,transparent)'};color:{t.manual ? 'var(--warn-ink)' : 'var(--accent-ink)'}"
                    aria-label="{t.name} futtatása">▶</button>
                  {#if r?.ms !== undefined}<span class="text-[12px] text-fg-3 font-mono-tnum">{r.ms} ms</span>{/if}
                </div>
              </li>
            {/each}
          </ul>
        </section>
      {/if}
    {/each}
  </div>
</div>

<script lang="ts">
  import { onMount } from 'svelte';
  import { dialogs, answerConfirm, undoDelete, flushPendingDelete } from '../lib/dialogs.svelte';

  let dialogEl = $state<HTMLDialogElement | null>(null);

  // A natív <dialog> adja a fókuszcsapdát, az Esc-et és a háttér letiltását
  $effect(() => {
    if (dialogs.confirm && dialogEl && !dialogEl.open) dialogEl.showModal();
  });

  // Oldalváltáskor vagy az app háttérbe kerülésekor a függő törlés lefut,
  // különben az app bezárásakor elveszne
  onMount(() => {
    const flush = () => void flushPendingDelete();
    const onHashChange = () => { answerConfirm(false); flush(); };
    const onHidden = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHidden);
    };
  });
</script>

{#if dialogs.confirm}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <!-- A mellé kattintás a háttéren landol; billentyűzettel az Esc zárja -->
  <dialog bind:this={dialogEl} class="confirm" aria-labelledby="confirm-title" aria-describedby="confirm-text"
    oncancel={(e) => { e.preventDefault(); answerConfirm(false); }}
    onclick={(e) => { if (e.target === dialogEl) answerConfirm(false); }}>
    <div class="confirm-body">
      <h2 id="confirm-title">{dialogs.confirm.title}</h2>
      <p id="confirm-text">{dialogs.confirm.text}</p>
      <div class="confirm-actions">
        <button type="button" class="btn" onclick={() => answerConfirm(false)}>Mégse</button>
        <button type="button" class="btn btn-danger" onclick={() => answerConfirm(true)}>{dialogs.confirm.confirmLabel}</button>
      </div>
    </div>
  </dialog>
{/if}

<div class="snack-area" role="status">
  {#if dialogs.undoMessage}
    <div class="snack">
      <span class="snack-text">{dialogs.undoMessage}</span>
      <button type="button" onclick={undoDelete}>Visszavonás</button>
    </div>
  {:else if dialogs.error}
    <div class="snack snack-error"><span class="snack-text">{dialogs.error}</span></div>
  {/if}
</div>

<style>
  .confirm {
    width: min(360px, calc(100vw - 32px));
    margin: auto;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 22px;
    background: var(--bg-card);
    color: var(--fg-1);
    box-shadow: var(--shadow-lg);
    animation: pop 180ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .confirm::backdrop { background: rgba(15, 12, 10, 0.45); animation: fade 180ms ease; }
  .confirm-body { padding: 22px 20px 16px; }
  .confirm h2 { margin: 0 0 6px; font-size: 18px; font-weight: 600; letter-spacing: -0.01em; }
  .confirm p { margin: 0; font-size: 14px; line-height: 1.5; color: var(--fg-2); overflow-wrap: anywhere; }
  .confirm-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 20px; }
  .btn {
    min-height: 44px;
    border-radius: 14px;
    border: 1px solid var(--line-strong);
    background: var(--bg-elev);
    color: var(--fg-1);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-danger { background: #b91c1c; border-color: #b91c1c; color: #fff; }

  .snack-area {
    position: fixed;
    left: 0;
    right: 0;
    bottom: calc(20px + env(safe-area-inset-bottom));
    z-index: 60;
    display: flex;
    justify-content: center;
    padding: 0 16px;
    pointer-events: none;
  }
  /* A téma ellentéte, hogy világosban és sötétben is elváljon az oldaltól */
  .snack {
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 440px;
    padding: 4px 6px 4px 18px;
    border-radius: 16px;
    background: var(--fg-1);
    color: var(--bg-card);
    font-size: 14px;
    font-weight: 500;
    box-shadow: var(--shadow-lg);
    pointer-events: auto;
    animation: pop 200ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .snack-text { min-width: 0; padding: 8px 0; overflow-wrap: anywhere; }
  .snack button {
    flex: none;
    min-height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: 12px;
    background: transparent;
    color: inherit;
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .snack-error { padding-right: 18px; background: #b91c1c; color: #fff; }

  .btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .snack button:focus-visible { outline: 2px solid currentColor; outline-offset: -2px; }

  @keyframes pop { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
  @keyframes fade { from { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) {
    .confirm, .confirm::backdrop, .snack { animation: none; }
  }
</style>
